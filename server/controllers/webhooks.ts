import { Request, Response } from "express";
import Stripe from "stripe";
import { prisma } from "../config/prisma.js";
import { inngest } from "../inngest/index.js";
import { adjustOrderStock } from "../utils/stock.js";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);

const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

// Find which order a payment belongs to. Returns undefined for payments that
// aren't from this app (a Stripe account can be shared between apps).
const findOrderId = async (paymentIntentId: string) => {
  const sessions = await stripe.checkout.sessions.list({
    payment_intent: paymentIntentId,
  });
  return sessions.data[0]?.metadata?.orderId;
};

const handlePaymentSucceeded = async (paymentIntentId: string) => {
  const orderId = await findOrderId(paymentIntentId);
  if (!orderId) return;

  const paidOrder = await prisma.$transaction(async (tx) => {
    // Stripe can send the same event more than once. Only the first one finds
    // the order unpaid, so stock is only taken once.
    const { count } = await tx.order.updateMany({
      where: { id: orderId, isPaid: false },
      data: { isPaid: true },
    });
    if (count === 0) return null;

    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    await adjustOrderStock(tx, order, "deduct");
    return order;
  });

  if (!paidOrder) {
    console.log(`Order ${orderId} is already paid or doesn't exist`);
    return;
  }

  const items = (Array.isArray(paidOrder.items) ? paidOrder.items : []) as any[];
  try {
    await inngest.send([
      ...items.map((item) => ({
        name: "inventory/stock.updated",
        data: { productId: item.product },
      })),
      { name: "order/placed", data: { orderId } },
    ]);
  } catch (error) {
    console.error("Failed to send order events:", error);
  }
};

// Remove an order that was never paid for
const removeUnpaidOrder = async (orderId?: string | null) => {
  if (!orderId) return;
  await prisma.order.deleteMany({
    where: { id: orderId, paymentMethod: "card", isPaid: false },
  });
};

export const stripeWebhook = async (request: Request, response: Response) => {
  if (!endpointSecret) {
    console.error("STRIPE_WEBHOOK_SECRET is not set");
    return response.sendStatus(500);
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      request.body,
      request.headers["stripe-signature"] as string,
      endpointSecret,
    );
  } catch (err: any) {
    console.log(`⚠️ Webhook signature verification failed.`, err.message);
    return response.sendStatus(400);
  }

  switch (event.type) {
    case "payment_intent.succeeded":
      await handlePaymentSucceeded(event.data.object.id);
      break;

    case "payment_intent.payment_failed":
      // Keep the order: the customer can retry with another card on the same
      // Stripe page. Unpaid orders stay hidden from the order lists.
      break;

    case "payment_intent.canceled":
      await removeUnpaidOrder(await findOrderId(event.data.object.id));
      break;

    case "checkout.session.expired":
      // The customer left without paying
      await removeUnpaidOrder(event.data.object.metadata?.orderId);
      break;

    default:
      console.log(`Unhandled event type ${event.type}`);
  }

  // Return a response to acknowledge receipt of the event
  response.json({ received: true });
};
