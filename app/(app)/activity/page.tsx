import { ListTodoIcon } from "lucide-react";
import type { Metadata } from "next";
import { Fragment, Suspense, type ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { rowTitle } from "@/components/ledger";
import { LocalTime } from "@/components/local-time";
import { ModalityIcon } from "@/components/modality-icon";
import { PageTitle } from "@/components/page-title";
import { Section } from "@/components/section-heading";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewerCheck } from "@/components/viewer-check";
import { getViewer } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { dbError } from "@/lib/db-error";
import type { BulkCriteria } from "@/lib/filters/bulk";
import { modalityStyle } from "@/lib/modality";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { UndoButton } from "./undo-button";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <>
      <ViewerCheck />
      <div className="flex min-h-8 items-center justify-between gap-3">
        <PageTitle>Activity</PageTitle>
        <Suspense>
          <BulkLink />
        </Suspense>
      </div>
      <Section title="Bulk changes" id="bulk-changes">
        <Suspense fallback={<ActionsSkeleton />}>
          <Actions />
        </Suspense>
      </Section>
    </>
  );
}

async function BulkLink() {
  if (!(await getViewer())) return null;
  return (
    // The margin keeps the row's height, or the page would move when the button arrives.
    <ButtonLink href="/workouts/bulk" size="sm" variant="outline" className="max-sm:-my-1.5 max-sm:h-11">
      <ListTodoIcon data-icon="inline-start" strokeWidth={1.75} />
      Bulk check-off
    </ButtonLink>
  );
}

const row = "grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-start gap-x-3 py-3";

function ActionsSkeleton() {
  return (
    <div aria-hidden className="flex flex-col divide-y border-b">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className={row}>
          <div className="flex flex-col gap-1.5 pt-0.5">
            <Skeleton className="h-7 w-10" />
            <Skeleton className="h-3 w-12" />
          </div>
          <div className="flex flex-col gap-2 pt-0.5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

function day(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(iso) ? formatDay(iso, { weekday: false }) : iso;
}

function Whole({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap">{children}</span>;
}

/** Unlike meta-dots, a line that wraps keeps its middot at the end. */
function MetaLine({ parts }: { parts: ReactNode[] }) {
  return (
    <p className="text-[0.8125rem] leading-[1.35] text-muted-foreground tabular-nums">
      {parts
        .filter((part) => part !== null)
        .map((part, i) => (
          <Fragment key={i}>
            {i > 0 && (
              <>
                <span className="mx-[0.3em] opacity-70">·</span>
                <wbr />
              </>
            )}
            {part}
          </Fragment>
        ))}
    </p>
  );
}

async function Actions() {
  if (!(await getViewer()))
    return (
      <EmptyState
        title="Bulk changes need an account"
        description="Signed in, you can mark a whole series done at once, and undo it here."
        action={
          <ButtonLink href="/login?next=/activity" size="sm" variant="outline" className="max-sm:h-11">
            Sign in
          </ButtonLink>
        }
      />
    );
  const supabase = await createClient();
  const [{ data: actions, error }, modalities, people] = await Promise.all([
    supabase
      .from("bulk_actions")
      .select("id, op, criteria, done_on, affected, created_at, undone_at")
      .order("id", { ascending: false })
      .limit(50),
    supabase.from("modalities").select("slug, name"),
    supabase.from("people").select("slug, display_name"),
  ]);
  const failed = error ?? modalities.error ?? people.error;
  if (failed) throw dbError(failed);
  const modalityName = new Map((modalities.data ?? []).map((m) => [m.slug, m.name]));
  const personName = new Map((people.data ?? []).map((p) => [p.slug, p.display_name]));
  const latestUndoable = actions?.find((a) => !a.undone_at)?.id;

  if (!actions?.length) {
    return (
      <EmptyState
        title="No bulk changes yet"
        description="Mark a whole series done at once with Bulk check-off. Each change shows up here, and the latest one can be undone."
      />
    );
  }

  return (
    <ul className="flex flex-col divide-y border-b">
      {actions.map((a) => {
        const c = a.criteria as BulkCriteria;
        const trainers = c.people ?? [];
        const criteria: ReactNode[] = [
          c.modality ? (
            <Whole key="modality">
              {/* -0.215em centres the icon on the capitals. */}
              <ModalityIcon
                slug={c.modality}
                style={modalityStyle(c.modality)}
                className="mr-1.5 inline size-[1.15em] align-[-0.215em] text-(--mod)"
              />
              {modalityName.get(c.modality) ?? c.modality}
            </Whole>
          ) : (
            <Whole key="modality">{c.release_kind === "program" ? "Programs" : "All modalities"}</Whole>
          ),
          trainers.length > 0 ? (
            <Fragment key="people">
              {trainers.map((slug, i) => (
                <Fragment key={slug}>
                  {i > 0 && ", "}
                  <Whole>{personName.get(slug) ?? slug}</Whole>
                </Fragment>
              ))}
            </Fragment>
          ) : null,
          c.ep_from !== undefined || c.ep_to !== undefined ? (
            <Whole key="episodes">
              Ep {c.ep_from ?? "…"}–{c.ep_to ?? "…"}
            </Whole>
          ) : null,
          c.released_from || c.released_to ? (
            <Fragment key="released">
              <Whole>{c.released_from ? day(c.released_from) : "…"}</Whole> →{" "}
              <Whole>{c.released_to ? day(c.released_to) : "…"}</Whole>
            </Fragment>
          ) : null,
          c.exclude_eps?.length ? `except ${c.exclude_eps.join(", ")}` : null,
        ];
        const undone = Boolean(a.undone_at);
        return (
          <li key={a.id} className={row}>
            <span className="flex flex-col pt-0.5">
              <span className={cn("font-display text-[1.875rem] leading-none", undone && "text-muted-foreground")}>
                {a.affected.toLocaleString()}
              </span>
              <span className="mt-1 text-xs text-muted-foreground">workout{a.affected === 1 ? "" : "s"}</span>
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <span className={cn(rowTitle, undone && "text-muted-foreground")}>
                {a.op === "mark_done" ? "Marked done" : "Marked not done"}
              </span>
              <MetaLine parts={criteria} />
              <MetaLine
                parts={[
                  <LocalTime key="at" iso={a.created_at} />,
                  a.done_on ? <Whole key="on">done on {day(a.done_on)}</Whole> : null,
                ]}
              />
            </div>
            <div className="self-center">
              {undone ? (
                <span className="text-[0.8125rem] text-muted-foreground">Undone</span>
              ) : a.id === latestUndoable ? (
                <UndoButton actionId={a.id} />
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
