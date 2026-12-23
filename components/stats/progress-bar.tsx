import { cn } from "@/lib/utils";

/** Decorative (aria-hidden): always pair it with the written figure. */
export function ProgressBar({ value, max, className }: { value: number; max: number; className?: string }) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <span
      aria-hidden
      data-slot="progress-bar"
      className={cn("block h-1 overflow-hidden rounded-[2px] bg-viz-track", className)}
    >
      <span
        className={cn("block h-full rounded-[2px] bg-viz-fill", share > 0 && "min-w-1")}
        style={{ width: `${share * 100}%` }}
      />
    </span>
  );
}
