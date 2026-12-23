"use client"; // Error boundaries must be Client Components.

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <EmptyState
      role="alert"
      as="h1"
      ruled
      title="Something went wrong"
      description="This page couldn't load. Try again, or head back to your workouts."
      action={
        <>
          <Button type="button" onClick={() => retry()}>
            Try again
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              // push() alone keeps this boundary up when /workouts itself failed, so retry in the same transition.
              startTransition(() => {
                router.push("/workouts");
                retry();
              })
            }
          >
            Go to workouts
          </Button>
        </>
      }
    />
  );
}
