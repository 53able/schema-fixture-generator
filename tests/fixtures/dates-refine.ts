import { z } from "zod";

export const Event = z.object({
  title: z.string().min(1),
  startsAt: z.date(),
  attendees: z.bigint().optional(),
});

export const Range = z
  .object({ a: z.number().int().min(0).max(100), b: z.number().int().min(0).max(100) })
  .refine((value) => value.a < value.b, { message: "a must be less than b" });

export const Impossible = z.object({ n: z.number() }).refine(() => false, { message: "never valid" });
