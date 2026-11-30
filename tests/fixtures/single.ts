import { z } from "zod";

export const Only = z.object({ ok: z.boolean() });
