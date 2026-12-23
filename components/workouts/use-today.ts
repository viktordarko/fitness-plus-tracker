import { useSyncExternalStore } from "react";
import { todayIn } from "@/lib/dates";

const noopSubscribe = () => () => {};

/** The reader's own date (YYYY-MM-DD); undefined on the server, which can't know it, and while hydrating. */
export function useToday(): string | undefined {
  return useSyncExternalStore(
    noopSubscribe,
    () => todayIn(),
    () => undefined,
  );
}
