import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { rowTitle } from "@/components/ledger";
import { ModalityMark } from "@/components/modality-mark";
import { PageTitle } from "@/components/page-title";
import { ProgressBar } from "@/components/stats/progress-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerCheck } from "@/components/viewer-check";
import { LocalDoneCount, LocalProgressBar } from "@/components/workouts/local-progress";
import { getViewer } from "@/lib/auth";
import { dbError } from "@/lib/db-error";
import { catalogClient } from "@/lib/supabase/catalog";

export const metadata: Metadata = { title: "Programs" };

export default function ProgramsPage() {
  return (
    <>
      <ViewerCheck />
      <PageTitle>Programs</PageTitle>
      <Suspense fallback={<ProgramsSkeleton />}>
        <Programs />
      </Suspense>
    </>
  );
}

function ProgramsSkeleton() {
  return (
    <div aria-hidden className="flex flex-col divide-y border-b rule-top">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-x-4 py-3.5">
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
          <div className="flex flex-col items-end gap-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-1 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

async function Programs() {
  const viewer = await getViewer();
  const supabase = await catalogClient(viewer);
  const { data: programs, error } = await supabase
    .from("programs")
    .select("slug, name, modalities(name, slug), program_episodes(workout_id, workouts!inner(user_workouts(is_done)))")
    .eq("program_episodes.workouts.archived", false)
    .is("source_missing_at", null)
    .order("name");
  if (error) throw dbError(error);

  if (!programs?.length)
    return (
      <EmptyState ruled title="No programs yet" description="Programs show up here once the catalog lists them." />
    );

  return (
    <ul className="flex flex-col divide-y border-b rule-top">
      {programs.map((p) => {
        const ids = p.program_episodes.map((e) => e.workout_id);
        const total = ids.length;
        const done = p.program_episodes.filter((e) => e.workouts.user_workouts.some((u) => u.is_done)).length;
        return (
          <li key={p.slug}>
            <Link
              href={`/programs/${p.slug}`}
              className="-mx-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-lg px-2 py-3.5 focus-ring-inset transition-colors hover:bg-accent"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className={`${rowTitle} text-balance`}>{p.name}</span>
                <span className="meta-dots flex min-w-0 text-[0.8125rem] text-muted-foreground tabular-nums">
                  {p.modalities ? (
                    <ModalityMark slug={p.modalities.slug} name={p.modalities.name} />
                  ) : (
                    <span>Program</span>
                  )}
                  <span className="shrink-0">
                    {total ? `${total} episode${total === 1 ? "" : "s"}` : "Episodes not listed yet"}
                  </span>
                </span>
              </span>
              {total > 0 && (
                <span className="flex w-24 flex-col items-end gap-1.5 text-[0.8125rem] text-muted-foreground tabular-nums">
                  <span className="whitespace-nowrap">
                    <b className="font-semibold text-foreground">{viewer ? done : <LocalDoneCount ids={ids} />}</b> of{" "}
                    {total} done
                  </span>
                  {viewer ? (
                    <ProgressBar value={done} max={total} className="w-full" />
                  ) : (
                    <LocalProgressBar ids={ids} className="w-full" />
                  )}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
