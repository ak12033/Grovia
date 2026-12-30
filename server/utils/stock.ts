import { Prisma } from "../generated/prisma/client.js";

type StockOrder = {
  items: Prisma.JsonValue;
  paymentMethod: string;
  isPaid: boolean | null;
};

// Put an order's items back in stock ("restore") or take them out ("deduct").
// Unpaid card orders are skipped: their stock is only taken once payment succeeds.
export const adjustOrderStock = async (
  tx: Prisma.TransactionClient,
  order: StockOrder,
  action: "restore" | "deduct",
) => {
  if (order.paymentMethod === "card" && !order.isPaid) return;

  const items = (Array.isArray(order.items) ? order.items : []) as any[];

  for (const item of items) {
    // updateMany doesn't throw if the product no longer exists
    await tx.product.updateMany({
      where: { id: item.product },
      data: {
        stock:
          action === "restore"
            ? { increment: item.quantity }
            : { decrement: item.quantity },
      },
    });
  }
};
