import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** @param ruled leave it off inside a Section, whose heading already draws the rule. */
export function EmptyState({
  title,
  description,
  action,
  as: Title = "p",
  ruled = false,
  className,
  ...props
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  as?: "p" | "h1" | "h2" | "h3";
  ruled?: boolean;
} & Omit<ComponentProps<"div">, "title">) {
  return (
    <div
      data-slot="empty-state"
      className={cn("flex flex-col items-start gap-1", ruled && "pt-3 rule-top", className)}
      {...props}
    >
      <Title className="font-display text-[1.375rem] leading-[1.1]">{title}</Title>
      {description && (
        <p className="max-w-[34em] text-[0.84375rem] leading-snug text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-2.5 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}
