import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);

// Thrown inside a transaction so the cancellation is rolled back too
export class RefundError extends Error {
  status = 409;
  constructor() {
    super("Refund failed, so the order was not cancelled. Please try again");
  }
}

type RefundOrder = {
  id: string;
  paymentMethod: string;
  isPaid: boolean | null;
  createdAt: Date;
};

export const needsRefund = (order: RefundOrder) =>
  order.paymentMethod === "card" && order.isPaid === true;

// Refund a paid card order in full
export const refundOrder = async (order: RefundOrder) => {
  if (!needsRefund(order)) return;

  try {
    // The checkout session is created right after the order, so only the
    // sessions from around that time need to be searched
    const createdAt = Math.floor(order.createdAt.getTime() / 1000);
    const sessions = stripe.checkout.sessions.list({
      created: { gte: createdAt - 60, lte: createdAt + 300 },
      limit: 100,
    });

    let paymentIntent: string | undefined;
    for await (const session of sessions) {
      if (session.metadata?.orderId !== order.id) continue;
      paymentIntent =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id;
      break;
    }
    if (!paymentIntent) throw new Error("No Stripe payment found");

    await stripe.refunds.create({ payment_intent: paymentIntent });
  } catch (error: any) {
    // Already refunded, e.g. from the Stripe dashboard
    if (error.code === "charge_already_refunded") return;
    console.error(`Refund failed for order ${order.id}:`, error.message);
    throw new RefundError();
  }
};
