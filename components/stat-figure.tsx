import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface StatFigureProps {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  caption?: ReactNode;
  /** Shown between the figure and the caption. */
  children?: ReactNode;
  /** "lg" for the stats tiles, "md" for the workout detail's score row. */
  size?: "lg" | "md";
  /** For a text value such as the music genre: smaller, truncated on one line. */
  text?: boolean;
  as?: "div" | "li";
  /** Renders <dt> and <dd>: the root must then be a div inside a <dl>. */
  dl?: boolean;
  className?: string;
}

export function StatFigure({
  label,
  value,
  unit,
  caption,
  children,
  size = "lg",
  text = false,
  as: Root = "div",
  dl = false,
  className,
}: StatFigureProps) {
  const Term = dl ? "dt" : "span";
  const Detail = dl ? "dd" : "span";
  const lg = size === "lg";
  return (
    <Root
      data-slot="stat-figure"
      className={cn(
        "flex min-w-0 flex-col",
        lg ? "min-h-[104px] pt-[11px] pb-[13px]" : "pt-[9px] pb-[11px]",
        className,
      )}
    >
      <Term className={cn("font-medium text-muted-foreground", lg ? "text-[12.5px]" : "text-xs")}>{label}</Term>
      <Detail
        className={cn(
          "font-display",
          lg ? "my-1.5" : "mt-[5px]",
          // cn drops a leading-* that comes before a text-* size.
          text
            ? cn("truncate font-[750]", lg ? "text-3xl" : "pt-1 text-[22px]", "leading-[1.1]")
            : cn(lg ? "text-[44px]" : "text-[30px]", "leading-none"),
        )}
      >
        {value}
        {unit !== undefined && unit !== null && (
          <span className={cn("ml-[3px] font-bold tracking-[0.01em]", lg ? "text-xl" : "text-base")}>{unit}</span>
        )}
      </Detail>
      {children}
      {caption !== undefined && caption !== null && (
        <Detail className="mt-auto text-[12.5px] text-muted-foreground tabular-nums">{caption}</Detail>
      )}
    </Root>
  );
}

/**
 * "tiles": 2x2 on phones, one row of four from sm. "row": side by side, the last cell takes the remaining width.
 * Match `as` in the figures: "dl" needs StatFigure's `dl`, "ul" its as="li".
 */
export function StatLedger({
  layout = "tiles",
  as: Root = "dl",
  className,
  children,
  ...props
}: {
  layout?: "tiles" | "row";
  as?: "dl" | "ul" | "div";
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
}) {
  return (
    <Root
      data-slot="stat-ledger"
      className={cn(
        "border-b rule-top",
        layout === "tiles"
          ? "grid grid-cols-2 *:even:border-l *:even:pl-4 *:nth-[n+3]:border-t sm:grid-cols-4 sm:*:nth-[n+2]:border-l sm:*:nth-[n+2]:pl-4 sm:*:nth-[n+3]:border-t-0"
          : "flex *:pr-[18px] *:not-first:border-l *:not-first:pl-4 *:last:min-w-0 *:last:flex-1 *:last:pr-0",
        className,
      )}
      {...props}
    >
      {children}
    </Root>
  );
}
