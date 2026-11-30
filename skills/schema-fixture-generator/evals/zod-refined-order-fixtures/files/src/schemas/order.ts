import { z } from "zod";

const LineItem = z.strictObject({
  sku: z.string().regex(/^[A-Z]{3}-\d{4}$/),
  quantity: z.int().min(1).max(20),
  unitPrice: z.int().min(100).max(50000),
});

export const OrderSchema = z
  .strictObject({
    id: z.uuid(),
    customerEmail: z.email(),
    status: z.enum(["pending", "paid", "shipped", "cancelled"]),
    items: z.array(LineItem).min(1).max(4),
    discountPercent: z.int().min(0).max(100),
    maxDiscountPercent: z.int().min(0).max(100),
    orderedAt: z.iso.datetime(),
    shippedAt: z.iso.datetime().nullable(),
    note: z.string().max(80).optional(),
  })
  .refine((order) => order.discountPercent <= order.maxDiscountPercent, {
    message: "discountPercent must not exceed maxDiscountPercent",
    path: ["discountPercent"],
  })
  .refine((order) => (order.status === "shipped") === (order.shippedAt !== null), {
    message: "shippedAt must be set exactly when status is shipped",
    path: ["shippedAt"],
  });

export type Order = z.infer<typeof OrderSchema>;
