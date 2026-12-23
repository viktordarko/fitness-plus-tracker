import { EmptyState } from "@/components/empty-state";
import { ButtonLink } from "@/components/ui/button";

/** Next.js ships this file with every route under the segment, so keep it free of client code. */
export default function NotFound() {
  return (
    <EmptyState
      as="h1"
      ruled
      title="Not found"
      description="This workout or program isn't in the catalog any more, or the link is mistyped."
      action={
        <ButtonLink href="/workouts" variant="outline" size="sm" className="max-sm:h-11">
          Back to workouts
        </ButtonLink>
      }
    />
  );
}
