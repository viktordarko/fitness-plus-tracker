import { Skeleton } from "@/components/ui/skeleton";
import { workoutRowColumns, workoutRowGrid } from "@/components/workouts/workout-row";
import { cn } from "@/lib/utils";

export function WorkoutRowSkeleton({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden data-slot="workout-row-skeleton" className={cn("flex flex-col divide-y", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={workoutRowGrid}>
          <div className={cn("grid min-w-0 items-center gap-3", workoutRowColumns)}>
            <Skeleton className="h-11 w-14 rounded-lg" />
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-3/5 md:w-2/5" />
              <Skeleton className="h-3 w-2/5 md:hidden" />
            </div>
            <Skeleton className="hidden h-4 w-11 justify-self-end md:block" />
            <Skeleton className="ml-4 hidden h-3 w-24 md:block" />
          </div>
          <Skeleton className="size-11 rounded-full" />
        </div>
      ))}
    </div>
  );
}
