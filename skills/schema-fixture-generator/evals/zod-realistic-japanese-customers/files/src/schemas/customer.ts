import { z } from "zod";

export const CustomerSchema = z.object({
  id: z.uuid(),
  name: z.string().min(2).max(20),
  email: z.email(),
  plan: z.enum(["free", "standard", "premium"]),
  address: z.object({
    postalCode: z.string().regex(/^\d{3}-\d{4}$/),
    prefecture: z.string().min(2).max(4),
    city: z.string().min(1).max(20),
  }),
  registeredAt: z.iso.datetime(),
  memo: z.string().max(50).optional(),
});

export type Customer = z.infer<typeof CustomerSchema>;
