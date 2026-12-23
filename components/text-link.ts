import { cn } from "@/lib/utils";

/*
 * Shared by server and client components, so keep this module free of "use client".
 * Underlines never use --input: it is too faint. On phones add "max-sm:tap-target" for a 44px touch target.
 */

export const inlineFocus = "rounded-[2px] focus-ring";

export const textLink = cn(
  "font-medium text-foreground underline decoration-muted-foreground decoration-1 underline-offset-3 transition-colors hover:decoration-current",
  inlineFocus,
);

/** For links inside muted meta text. */
export const metaLink = cn(
  "underline decoration-current decoration-1 underline-offset-3 transition-colors hover:text-foreground",
  inlineFocus,
);
