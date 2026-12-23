import { ChevronLeftIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Leave 22px between it and the page title. */
export function BackLink({ className, children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        "tap-target -mt-1.5 -ml-[5px] inline-flex items-center gap-0.5 self-start rounded-sm text-[14.5px] font-medium text-muted-foreground focus-ring transition-colors hover:text-foreground",
        className,
      )}
      {...props}
    >
      <ChevronLeftIcon aria-hidden className="size-[18px]" strokeWidth={2} />
      {children}
    </Link>
  );
}
