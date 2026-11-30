import { z } from "zod";

export const Role = z.enum(["admin", "member", "guest"]);

export const User = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string().min(1).max(40),
  age: z.int().min(0).max(120),
  role: Role,
  nickname: z.string().nullable().optional(),
  createdAt: z.iso.datetime(),
  tags: z.array(z.string()).max(3),
});

export const notASchema = { hello: "world" };
