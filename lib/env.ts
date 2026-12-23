import { z } from "zod";

/** Public values are inlined at build time, so each must be read as a literal `process.env.X`. */
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

export function serverEnv() {
  return z
    .object({ SUPABASE_SECRET_KEY: z.string().min(1) })
    .parse({ SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY });
}

/** Apart from serverEnv(), so the manual sync works without CRON_SECRET. */
export function cronEnv() {
  return z.object({ CRON_SECRET: z.string().min(16) }).parse({ CRON_SECRET: process.env.CRON_SECRET });
}
