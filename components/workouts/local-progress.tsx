"use client";

import { ProgressBar } from "@/components/stats/progress-bar";
import { useLocalLog } from "@/lib/local-log";

/** How many of these workouts a signed-out visitor has ticked in this browser. */
function useLocalDone(ids: string[]): number {
  const log = useLocalLog();
  return ids.filter((id) => log[id]?.done).length;
}

export function LocalDoneCount({ ids }: { ids: string[] }) {
  return useLocalDone(ids);
}

export function LocalProgressBar({ ids, className }: { ids: string[]; className?: string }) {
  return <ProgressBar value={useLocalDone(ids)} max={ids.length} className={className} />;
}
