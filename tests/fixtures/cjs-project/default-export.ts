import { z } from "zod";

export default z.object({ label: z.string().min(1) });
