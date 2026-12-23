"use client"; // Error boundaries must be Client Components.

import { useEffect } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button, ButtonLink } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";

/** Catches errors on public pages and in the (app) layout itself, which it replaces: it needs its own <main>. */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(2.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-10">
      <Wordmark href="/" className="self-start" />
      <EmptyState
        role="alert"
        as="h1"
        ruled
        title="Something went wrong"
        description="This page couldn't load. Check your connection and try again."
        action={
          <>
            <Button type="button" onClick={() => retry()}>
              Try again
            </Button>
            <ButtonLink href="/" variant="outline">
              Go to the home page
            </ButtonLink>
          </>
        }
      />
    </main>
  );
}
