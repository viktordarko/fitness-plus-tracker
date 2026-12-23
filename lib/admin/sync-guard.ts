import { z } from "zod";

const guardSchema = z.object({ tripped: z.boolean(), reasons: z.array(z.string()) });

export interface GuardRun {
  mode: string;
  status: string;
  guard: unknown;
}

/** Empty when the guard didn't trip, and for older runs that saved no guard. */
export function guardReasons(run: GuardRun | null | undefined): string[] {
  const guard = guardSchema.safeParse(run?.guard);
  return guard.success && guard.data.tripped ? guard.data.reasons : [];
}

/** Whether to offer "Apply anyway". A newer preview outranks an apply run that is waiting for review. */
export function canForceSync(latest: GuardRun | null | undefined, latestApply: GuardRun | null | undefined): boolean {
  if (latest?.mode === "preview") {
    const guard = guardSchema.safeParse(latest.guard);
    if (guard.success) return guard.data.tripped;
  }
  return latestApply?.status === "needs_review";
}
