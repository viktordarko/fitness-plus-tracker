import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Give it an accessible name: role="group" with aria-labelledby, or a fieldset with a legend.
 * For equal-width segments pass "flex w-full" here and "flex-1" on each item.
 */
export function SegmentedControl({
  size = "default",
  className,
  ...props
}: ComponentProps<"div"> & { size?: "default" | "lg" }) {
  return (
    <div
      data-slot="segmented-control"
      data-size={size}
      className={cn(
        "inline-flex rounded-lg bg-card inset-ring inset-ring-input forced-colors:border",
        size === "lg" ? "h-11" : "h-11 sm:h-10",
        className,
      )}
      {...props}
    />
  );
}

/** The invisible semibold copy reserves the width, so pressing a segment does not nudge its neighbours. */
export function SegmentedControlItem({
  pressed,
  className,
  children,
  type = "button",
  ...props
}: Omit<ComponentProps<"button">, "aria-pressed"> & { pressed: boolean }) {
  return (
    <button
      data-slot="segmented-control-item"
      type={type}
      aria-pressed={pressed}
      className={cn(
        "relative grid cursor-pointer place-items-center rounded-lg px-[15px] text-sm font-medium text-foreground transition-colors duration-150 select-none",
        // Dividers, hidden next to the pressed segment.
        "not-first:before:absolute not-first:before:inset-y-[9px] not-first:before:left-0 not-first:before:w-px not-first:before:bg-border",
        "aria-pressed:forced-on aria-pressed:bg-primary aria-pressed:font-semibold aria-pressed:text-primary-foreground aria-pressed:before:hidden [[aria-pressed=true]+&]:before:hidden",
        "focus-ring hover:not-aria-pressed:bg-accent focus-visible:z-1 disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span aria-hidden className="invisible col-start-1 row-start-1 font-semibold">
        {children}
      </span>
      <span className="col-start-1 row-start-1">{children}</span>
    </button>
  );
}
