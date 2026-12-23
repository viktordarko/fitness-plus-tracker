import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { ButtonLink } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";

export const metadata: Metadata = { title: "Not found" };

/** For URLs that match no route. Rendered outside the (app) layout, so it needs its own <main>. */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(2.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-10">
      <Wordmark href="/" className="self-start" />
      <EmptyState
        as="h1"
        ruled
        title="Not found"
        description="There's no page at this address. The link may be mistyped or out of date."
        action={
          <ButtonLink href="/workouts" variant="outline" size="sm" className="max-sm:h-11">
            Go to workouts
          </ButtonLink>
        }
      />
    </main>
  );
}
