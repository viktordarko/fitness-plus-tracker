"use client";

import { useSyncExternalStore } from "react";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

const noopSubscribe = () => () => {};

/** The server renders UTC; the browser swaps in local time after hydration. */
export function LocalTime({ iso, className }: { iso: string; className?: string }) {
  const text = useSyncExternalStore(
    noopSubscribe,
    () => formatDateTime(iso),
    () => `${formatDateTime(iso, "UTC")} UTC`,
  );
  return (
    <time dateTime={iso} className={cn("whitespace-nowrap tabular-nums", className)}>
      {text}
    </time>
  );
}
