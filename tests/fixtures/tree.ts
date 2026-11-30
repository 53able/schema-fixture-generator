import { z } from "zod";

export const Category = z.object({
  name: z.string().min(1),
  get children() {
    return z.array(Category);
  },
});
