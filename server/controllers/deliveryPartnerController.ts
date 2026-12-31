// Login Delivery Partner

import { Request, Response } from "express";
import { prisma } from "../config/prisma.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { adjustOrderStock } from "../utils/stock.js";
import { needsRefund, refundOrder } from "../utils/refund.js";

const generateToken = (id: string) => {
  return jwt.sign({ id, role: "delivery" }, process.env.JWT_SECRET as string, {
    expiresIn: "30d",
  });
};

// POST /api/delivery/login
export const loginPartner = async (req: Request, res: Response) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res
      .status(400)
      .json({ message: "Please provide email and password" });
  }

  const partner = await prisma.deliveryPartner.findUnique({
    where: { email: email.toLowerCase() },
  });

  if (!partner) {
    return res.status(401).json({ message: "Invalid email or password" });
  }

  if (!partner.isActive) {
    return res
      .status(403)
      .json({ message: "Your account has been deactivated" });
  }

  const isMatch = await bcrypt.compare(password, partner.password);
  if (!isMatch) {
    return res.status(401).json({ message: "Invalid email or password" });
  }

  const token = generateToken(partner.id);
  const { password: _, ...partnerData } = partner;

  res.json({ partner: partnerData, token });
};

// Get assigned deliveries
// GET /api/delivery/my-deliveries
export const getMyDeliveries = async (req: Request, res: Response) => {
  const { status } = req.query;

  const where: any = { deliveryPartnerId: req.partner!.id };

  if (status === "active") {
    where.status = { in: ["Assigned", "Packed", "Out for Delivery"] };
  } else if (status === "completed") {
    where.status = { in: ["Delivered", "Cancelled"] };
  }

  const orders = await prisma.order.findMany({
    where,
    omit: { deliveryOtp: true }, // only the customer may see the OTP
    include: { user: { select: { name: true, email: true, phone: true } } },
    orderBy: { createdAt: "desc" },
  });

  res.json({ orders });
};

// Get single delivery detail
// GET /api/delivery/my-deliveries/:id
export const getDeliveryDetail = async (req: Request, res: Response) => {
  const order = await prisma.order.findFirst({
    where: { id: req.params.id as string, deliveryPartnerId: req.partner!.id }, // ← must belong to THIS rider
    omit: { deliveryOtp: true },
    include: { user: { select: { name: true, email: true, phone: true } } },
  });

  if (!order) {
    return res.status(404).json({ message: "Delivery not found" });
  }
  res.json({ order });
};

// Complete delivery with OTP
// PUT /api/delivery/my-deliveries/:id/complete
export const completeDelivery = async (req: Request, res: Response) => {
  const { otp } = req.body;
  const order = await prisma.order.findFirst({
    where: { id: req.params.id as string, deliveryPartnerId: req.partner!.id },
  });

  if (!order || order.status === "Cancelled" || order.status === "Delivered") {
    return res.status(400).json({ message: "Invalid Request" });
  }

  if (!order.deliveryOtp || order.deliveryOtp !== otp) {
    return res.status(400).json({ message: "Invalid OTP" });
  }

  const history = order.statusHistory as any[];

  history.push({
    status: "Delivered",
    note: "Delivered by partner",
    timestamp: new Date(),
  });

  const updatedOrder = await prisma.order.update({
    where: { id: order.id },
    omit: { deliveryOtp: true },
    // cash is collected on delivery, so the order is now paid
    data: {
      status: "Delivered",
      statusHistory: history,
      deliveryOtp: "",
      isPaid: true,
    },
  });

  res.json({ order: updatedOrder, message: "Delivery completed successfully" });
};

// Cancel delivery
// PUT /api/delivery/my-deliveries/:id/cancel
export const cancelDelivery = async (req: Request, res: Response) => {
  const { reason } = req.body;

  const order = await prisma.order.findFirst({
    where: { id: req.params.id as string, deliveryPartnerId: req.partner!.id },
  });

  if (!order) {
    return res.status(404).json({ message: "Delivery not found" });
  }

  if (order.status === "Delivered") {
    return res.status(400).json({ message: "Cannot cancel a delivered order" });
  }

  if (order.status === "Cancelled") {
    return res.status(400).json({ message: "Order is already cancelled" });
  }

  const history = order.statusHistory as any[];

  history.push({
    status: "Cancelled",
    note:
      (reason || "") + (needsRefund(order) ? " (payment refunded)" : ""),
    timestamp: new Date(),
  });

  // Cancel, restore stock and refund together. The status check makes sure this
  // only happens once, even if two requests arrive at the same time.
  const updatedOrder = await prisma.$transaction(async (tx) => {
    const { count } = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: "Cancelled", statusHistory: history },
    });
    if (count === 0) return null;

    await adjustOrderStock(tx, order, "restore");
    // Last step: if the refund fails, the cancellation is rolled back
    await refundOrder(order);
    return tx.order.findUnique({
      where: { id: order.id },
      omit: { deliveryOtp: true },
    });
  }, { timeout: 20000 }); // Stripe can take longer than the 5s default

  if (!updatedOrder) {
    return res
      .status(409)
      .json({ message: "Order was just updated, please refresh" });
  }

  res.json({ order: updatedOrder, message: "Delivery cancelled" });
};

// Update order status
// PUT /api/delivery/my-deliveries/:id/status
export const updateDeliveryStatus = async (req: Request, res: Response) => {
  const { status } = req.body;
  const allowedStatuses = ["Packed", "Out for Delivery"];

  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ message: "Invalid status update" });
  }

  const order = await prisma.order.findFirst({
    where: { id: req.params.id as string, deliveryPartnerId: req.partner!.id },
  });

  if (!order) {
    return res.status(404).json({ message: "Delivery not found" });
  }

  // A cancelled order has already had its stock restored, so it must not be reopened here
  if (order.status === "Cancelled" || order.status === "Delivered") {
    return res
      .status(400)
      .json({ message: `Order is already ${order.status.toLowerCase()}` });
  }

  const history = order.statusHistory as any[];

  history.push({
    status,
    note: `Status updated to ${status}`,
    timestamp: new Date(),
  });

  const updatedOrder = await prisma.order.update({
    where: { id: order.id },
    omit: { deliveryOtp: true },
    data: { status, statusHistory: history },
  });

  res.json({ order: updatedOrder });
};

// Update live location
// PUT /api/delivery/my-deliveries/:id/location
export const updateLocation = async (req: Request, res: Response) => {
  const { lat, lng } = req.body;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return res.status(400).json({ message: "Invalid location" });
  }

  const order = await prisma.order.findFirst({
    where: {
      id: req.params.id as string,
      deliveryPartnerId: req.partner!.id,
      status: { in: ["Assigned", "Packed", "Out for Delivery"] },
    },
  });

  if (!order) {
    return res.status(404).json({ message: "Active delivery not found" });
  }

  await prisma.order.update({
    where: { id: order.id },
    data: { liveLocation: { lat, lng, updatedAt: new Date() } },
  });
  res.json({ success: true });
};
