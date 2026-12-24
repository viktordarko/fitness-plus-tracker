import type { ReactNode } from "react";

export interface WeekHeaderProps {
  title: ReactNode;
  detail?: ReactNode;
  /** Only for screen readers, between title and detail: ", " for a date, ": " for a theme. */
  separator?: string;
  aside?: ReactNode;
}

/**
 * z-30 sits above the app header's hairline (z-20) and below the header and tab bar (z-40).
 * Keep --week-header-h (app/globals.css) in step with its height, or focused rows hide under it.
 */
export function WeekHeader({ title, detail, separator = ", ", aside }: WeekHeaderProps) {
  return (
    <div className="sticky-under-header z-30 flex items-baseline justify-between gap-3 bg-background pt-2.25 pb-1.75 text-[0.78125rem] text-muted-foreground tabular-nums rule-top">
      <h2 className="flex min-w-0 items-baseline gap-2">
        <span className="shrink-0 font-display text-base tracking-[0.01em] text-foreground">{title}</span>
        {detail !== undefined && detail !== null && detail !== false && (
          <>
            <span className="sr-only">{separator}</span>
            <span className="truncate">{detail}</span>
          </>
        )}
      </h2>
      {aside !== undefined && aside !== null && aside !== false && <span className="shrink-0">{aside}</span>}
    </div>
  );
}

/** A plain div, not a named <section>, so a page of weeks does not flood the landmark list. */
export function WeekSection({ children, ...header }: WeekHeaderProps & { children: ReactNode }) {
  return (
    <div data-slot="week-section">
      <WeekHeader {...header} />
      <ul className="flex flex-col divide-y">{children}</ul>
    </div>
  );
}
