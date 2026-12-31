import { Request, Response } from "express";
import { prisma } from "../config/prisma.js";
import { inngest } from "../inngest/index.js";
import Stripe from "stripe";
import { adjustOrderStock } from "../utils/stock.js";
import { needsRefund, refundOrder } from "../utils/refund.js";

const ORDER_STATUSES = [
  "Placed",
  "Confirmed",
  "Assigned",
  "Packed",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
];

// Cancelling can call Stripe, which may take longer than the 5s default
const REFUND_TX_OPTIONS = { timeout: 20000 };

// Create order
// POST /api/orders
export const createOrder = async (req: Request, res: Response) => {
  const { items: rawItems, shippingAddress, paymentMethod } = req.body;

  // Check if order items are empty
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return res.status(400).json({ message: "No order items" });
  }

  if (paymentMethod !== "card" && paymentMethod !== "cash") {
    return res.status(400).json({ message: "Invalid payment method" });
  }

  if (!shippingAddress?.address || !shippingAddress?.city) {
    return res.status(400).json({ message: "Delivery address is required" });
  }

  // Quantities must be whole numbers of 1 or more. Repeated lines for the same
  // product are merged so stock is checked against their combined quantity.
  const quantities = new Map<string, number>();
  for (const item of rawItems) {
    if (
      typeof item?.product !== "string" ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1
    ) {
      return res.status(400).json({ message: "Invalid item quantity" });
    }
    quantities.set(
      item.product,
      (quantities.get(item.product) ?? 0) + item.quantity,
    );
  }
  const items = [...quantities].map(([product, quantity]) => ({
    product,
    quantity,
  }));

  //   Look up actual prices from the database
  const productIds = items.map((i: any) => i.product);
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
  });
  const productMap: Record<string, (typeof products)[0]> = {};
  products.forEach((p: any) => (productMap[p.id] = p));

  //   Check if product is in stock
  for (const item of items) {
    const product = productMap[item.product];
    if (!product || (product.stock ?? 0) < item.quantity) {
      return res.status(400).json({ message: "Product out of stock" });
    }
  }

  const orderItems = items.map((item: any) => {
    // looks up the product by id:
    // item.product = "abc123"
    // productMap["abc123"] = { name: "Apple", price: 2.99, stock: 10 }
    const dbProduct = productMap[item.product];
    if (!dbProduct) throw new Error(`Product ${item.product} not found`);
    return {
      product: dbProduct.id,
      name: dbProduct.name,
      image: dbProduct.image,
      price: dbProduct.price,
      quantity: item.quantity,
      unit: dbProduct.unit,
    };
  });

  const subtotal = orderItems.reduce(
    (sum: number, item: any) => sum + item.price * item.quantity,
    0,
  );
  const deliveryFee = subtotal > 20 ? 0 : 1.99;
  const tax = Math.round(subtotal * 0.08 * 100) / 100;
  const total = Math.round((subtotal + deliveryFee + tax) * 100) / 100;

  // Create the order and, for cash orders, take the stock in one transaction.
  // Card orders only take stock once the Stripe webhook confirms payment.
  const order = await prisma.$transaction(async (tx) => {
    const newOrder = await tx.order.create({
      data: {
        userId: req.user!.id,
        items: orderItems,
        shippingAddress,
        paymentMethod,
        subtotal,
        deliveryFee,
        tax,
        total,
        statusHistory: [
          {
            status: "Placed",
            note: "Order placed successfully",
            timestamp: new Date(),
          },
        ],
      },
    });

    if (paymentMethod !== "card") {
      await adjustOrderStock(tx, newOrder, "deduct", { requireStock: true });
    }
    return newOrder;
  });

  if (paymentMethod === "card") {
    // stripe payment link
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);
    // create session
    const session = await stripe.checkout.sessions.create({
      success_url: `${req.headers.origin}/orders?clearCart=true`,
      cancel_url: `${req.headers.origin}/checkout`,
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: "Payment Groceries",
            },
            unit_amount: Math.round(total * 100),
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      metadata: { orderId: order.id },
    });
    return res.json({url:session.url})
  }
  // Cash order: send background events before responding, because serverless
  // hosts like Vercel can stop the function once the response is sent.
  // The order is already saved, so a failure here must not fail the request.
  try {
    await inngest.send([
      ...orderItems.map((item: any) => ({
        name: "inventory/stock.updated",
        data: { productId: item.product },
      })),
      // auto assign the rider after 5 minutes
      { name: "order/placed", data: { orderId: order.id } },
    ]);
  } catch (error) {
    console.error("Failed to send order events:", error);
  }

  res.json({ order });
};

// Get user's orders
// Get /api/orders
export const getUserOrders = async (req: Request, res: Response) => {
  const { status } = req.query;

  //   Get all my orders EXCEPT ones where:
  //- payment method is card AND payment is not done yet
  const where: any = {
    userId: req.user?.id,
    NOT: [{ paymentMethod: "card", isPaid: false }],
  };

  if (status && status !== "all") {
    where.status = status;
  }

  const orders = await prisma.order.findMany({
    where,
    // join the deliveryPartner table but only give me name and phone, nothing else
    include: { deliveryPartner: { select: { name: true, phone: true } } },
    orderBy: { createdAt: "desc" },
  });

  res.json({ orders });
};

// Get single order
// GET /api/orders/:id
export const getSingleOrder = async (req: Request, res: Response) => {
  const order = await prisma.order.findFirst({
    where: { id: req.params.id as string, userId: req.user?.id },
    include: {
      deliveryPartner: {
        select: { name: true, phone: true, avatar: true, vehicleType: true },
      },
    },
  });
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }

  res.json({ order });
};

// Update order status (admin)
// PUT /api/orders/:id/status
export const updateOrderStatus = async (req: Request, res: Response) => {
  const { status, note } = req.body;

  if (!ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ message: "Invalid order status" });
  }

  const order = await prisma.order.findUnique({
    where: { id: req.params.id as string },
  });

  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }

  // Cancelling a paid card order refunds it, so it can't be reopened
  if (
    order.status === "Cancelled" &&
    status !== "Cancelled" &&
    needsRefund(order)
  ) {
    return res
      .status(400)
      .json({ message: "Cancelled card orders cannot be reopened" });
  }

  const cancelling = status === "Cancelled" && order.status !== "Cancelled";

  const history = (
    Array.isArray(order.statusHistory) ? order.statusHistory : []
  ) as any[];

  history.push({
    status,
    note:
      (note || `Order ${status.toLowerCase()}`) +
      (cancelling && needsRefund(order) ? " (payment refunded)" : ""),
    timestamp: new Date(),
  });

  const updatedOrder = await prisma.$transaction(async (tx) => {
    // The status check stops two simultaneous updates adjusting stock twice
    const { count } = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: {
        status,
        statusHistory: history,
        // cash is collected on delivery
        ...(status === "Delivered" && { isPaid: true }),
      },
    });
    if (count === 0) return null;

    // Restore stock when cancelling, take it again if a cancelled order is reopened
    if (cancelling) {
      await adjustOrderStock(tx, order, "restore");
      // Last step: if the refund fails, the cancellation is rolled back
      await refundOrder(order);
    } else if (status !== "Cancelled" && order.status === "Cancelled") {
      await adjustOrderStock(tx, order, "deduct", { requireStock: true });
    }
    return tx.order.findUnique({ where: { id: order.id } });
  }, REFUND_TX_OPTIONS);

  if (!updatedOrder) {
    return res
      .status(409)
      .json({ message: "Order was just updated, please refresh" });
  }

  res.json({ order: updatedOrder });
};

// Get all orders (admin)
// GET /api/orders/all
export const getAllOrders = async (req: Request, res: Response) => {
  const orders = await prisma.order.findMany({
    where: { NOT: [{ paymentMethod: "card", isPaid: false }] },
    include: {
      user: { select: { name: true, email: true } },
      deliveryPartner: { select: { name: true, phone: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ orders });
};

// Get Order Location
// GET /api/orders/:id/location
export const getOrderLocation = async (req: Request, res: Response) => {
  const order = await prisma.order.findFirst({
    where: { id: req.params.id as string, userId: req.user!.id },
    select: { liveLocation: true, status: true },
  });
  if (!order) return res.status(404).json({ message: "Order not found" });

  res.json({ liveLocation: order.liveLocation, status: order.status });
};
