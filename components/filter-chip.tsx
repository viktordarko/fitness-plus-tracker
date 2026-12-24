import { XIcon } from "lucide-react";
import Link from "next/link";
import { badgeVariants } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * On phones the 44px hit area reaches past the chip (hence overflow-visible): leave 9px clear above and below.
 * Wrap it in a min-w-0 element, so a long search text truncates.
 */
export function FilterChip({ href, children }: { href: string; children: string }) {
  return (
    <Link
      href={href}
      className={cn(
        badgeVariants({ variant: "secondary" }),
        "h-6.5 max-w-full justify-start text-[0.8125rem] max-sm:tap-target max-sm:overflow-visible",
      )}
    >
      <span className="min-w-0 truncate">{children}</span>
      <span className="sr-only">, remove filter</span>
      <XIcon data-icon="inline-end" aria-hidden className="text-muted-foreground" strokeWidth={2} />
    </Link>
  );
}
