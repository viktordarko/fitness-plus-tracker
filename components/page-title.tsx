import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function PageTitle({ className, ...props }: ComponentProps<"h1">) {
  return (
    <h1 data-slot="page-title" className={cn("font-display text-[2.125rem] leading-none", className)} {...props} />
  );
}
