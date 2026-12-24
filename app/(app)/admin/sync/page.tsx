import { ChevronRightIcon } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { LocalTime } from "@/components/local-time";
import { Section } from "@/components/section-heading";
import { StatFigure } from "@/components/stat-figure";
import { inlineFocus } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { canForceSync, guardReasons } from "@/lib/admin/sync-guard";
import { requireAdmin } from "@/lib/auth";
import { dbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import type { DiffSample, WarningSummary } from "@/lib/sync/run";
import {
  AdminHeader,
  Count,
  CountLedger,
  ErrorText,
  inlineCode,
  ListSkeleton,
  Notice,
  sentenceCase,
  SyncStatusBadge,
  syncTriggerLabel,
} from "../admin-ui";
import { SyncControls } from "./sync-controls";

export const metadata: Metadata = { title: "Catalog sync" };

export default function AdminSyncPage() {
  return (
    <>
      <AdminHeader
        back={{ href: "/admin", label: "Admin" }}
        title="Catalog sync"
        lede="Runs automatically every Wednesday. Admin edits always win over synced values."
      />
      <Suspense fallback={<SyncSkeleton />}>
        <Runs />
      </Suspense>
    </>
  );
}

function SyncSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-8">
      <div className="flex gap-2">
        <Skeleton className="h-11 w-32 rounded-lg" />
        <Skeleton className="h-11 w-28 rounded-lg" />
      </div>
      <ListSkeleton rows={4} />
    </div>
  );
}

const COUNT_LABELS: Record<string, string> = {
  parsed: "Rows read",
  inserts: "New",
  updates: "Updated",
  rekeys: "Re-keyed",
  adoptions: "Matched to manual",
  restores: "Restored",
  softDeletes: "Leaving the source",
  softDeleted: "Left the source",
  unchanged: "Unchanged",
  overrideConflicts: "Edit conflicts",
  appleIdsReleased: "Apple ids moved",
};

function RunCounts({ counts }: { counts: unknown }) {
  if (!counts || typeof counts !== "object") return null;
  const entries = Object.entries(counts as Record<string, unknown>);
  const numbers = entries.filter(
    (e): e is [string, number] => typeof e[1] === "number" && e[0] !== "written" && e[0] !== "skippedOverrideChanged",
  );
  const programs = (counts as { programs?: { programs?: number; episodes?: number; marked_missing?: number } })
    .programs;
  if (numbers.length === 0 && !programs) return null;
  return (
    <CountLedger aria-label="Run counts">
      {numbers.map(([key, value]) => (
        <StatFigure key={key} dl size="md" label={COUNT_LABELS[key] ?? key} value={<Count value={value} />} />
      ))}
      {programs && (
        <StatFigure
          dl
          size="md"
          label="Programs"
          value={<Count value={programs.programs ?? 0} />}
          caption={`${(programs.episodes ?? 0).toLocaleString()} episodes`}
        />
      )}
    </CountLedger>
  );
}

function Disclosure({ summary, open, children }: { summary: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group/disclosure border-b">
      <summary
        className={`flex cursor-pointer list-none items-center gap-1.5 py-3 text-[0.90625rem] font-medium tabular-nums [&::-webkit-details-marker]:hidden ${inlineFocus}`}
      >
        <ChevronRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open/disclosure:rotate-90 motion-reduce:transition-none"
          strokeWidth={2}
        />
        {summary}
      </summary>
      <div className="pb-4 pl-5.5">{children}</div>
    </details>
  );
}

function Reasons({ reasons }: { reasons: string[] }) {
  return (
    <ul className="mt-1 flex flex-col gap-1">
      {reasons.map((reason) => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  );
}

async function Runs() {
  await requireAdmin();
  const supabase = await createClient();
  const columns =
    "id, trigger, mode, status, forced, started_at, finished_at, counts, warnings, diff_sample, guard, error";
  const [{ data: runs, error }, { data: latestApply, error: applyError }] = await Promise.all([
    supabase.from("sync_runs").select(columns).order("id", { ascending: false }).limit(20),
    // Queried separately: any number of previews can follow a run that needs review.
    supabase
      .from("sync_runs")
      .select("id, mode, status, guard")
      .eq("mode", "apply")
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const failed = error ?? applyError;
  if (failed) throw dbError(failed);

  const latest = runs?.[0];
  const review = latestApply?.status === "needs_review" ? latestApply : null;
  const reviewReasons = guardReasons(review);
  // The notice on top already gives the reasons for the run under review.
  const latestReasons = latest?.id === review?.id ? [] : guardReasons(latest);
  const sample = latest?.diff_sample as DiffSample | null;
  const warnings = latest?.warnings as WarningSummary | null;
  const hasSample =
    !!sample && (sample.writes.length > 0 || sample.softDeletes.length > 0 || sample.overrideConflicts.length > 0);
  const hasWarnings = !!warnings && warnings.total > 0;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        {review && (
          <Notice>
            Run #{review.id} stopped before changing anything because the source looked broken.
            {reviewReasons.length > 0 ? <Reasons reasons={reviewReasons} /> : " Preview to see why."}
          </Notice>
        )}
        <SyncControls canForce={canForceSync(latest, latestApply)} />
      </div>

      {latest && (
        <Section id="latest-run" title={`Run #${latest.id}`} meta={<SyncStatusBadge status={latest.status} />}>
          <p className="meta-dots -mt-1.5 text-[0.8125rem] text-muted-foreground tabular-nums">
            <LocalTime iso={latest.started_at} />
            <span>
              {sentenceCase(latest.mode)}
              {latest.forced ? " (forced)" : ""}
            </span>
            <span>{syncTriggerLabel(latest.trigger)}</span>
          </p>
          {latestReasons.length > 0 && (
            <Notice>
              {latest.mode === "preview" ? "The source looks broken:" : "Forced although the source looked broken:"}
              <Reasons reasons={latestReasons} />
            </Notice>
          )}
          <RunCounts counts={latest.counts} />
          {latest.error && <ErrorText className="text-[0.84375rem] leading-snug">{latest.error}</ErrorText>}
          {(hasSample || hasWarnings) && (
            <div className="-mt-3 flex flex-col">
              {sample && sample.writes.length > 0 && (
                <Disclosure
                  summary={
                    <>
                      Changes <span className="text-muted-foreground">({sample.writes.length} shown)</span>
                    </>
                  }
                >
                  <ul className="flex flex-col gap-1.5 text-[0.8125rem] leading-snug">
                    {sample.writes.map((w) => (
                      <li key={`${w.kind}-${w.id}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <Badge variant="outline" className="h-5 px-1.5 text-xs">
                          {sentenceCase(w.restore ? "restore" : w.kind)}
                        </Badge>
                        <span className="min-w-0">
                          {w.title}
                          {w.changed.length > 0 && (
                            <span className="text-muted-foreground"> — {w.changed.join(", ")}</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              )}
              {sample && sample.softDeletes.length > 0 && (
                <Disclosure
                  summary={
                    <>
                      No longer in the source{" "}
                      <span className="text-muted-foreground">({sample.softDeletes.length})</span>
                    </>
                  }
                >
                  <ul className="flex flex-col gap-1 text-[0.8125rem] leading-snug">
                    {sample.softDeletes.map((d) => (
                      <li key={d.id}>{d.title ?? d.key}</li>
                    ))}
                  </ul>
                </Disclosure>
              )}
              {sample && sample.overrideConflicts.length > 0 && (
                <Disclosure
                  open
                  summary={
                    <>
                      Your edits whose source value changed{" "}
                      <span className="text-muted-foreground">({sample.overrideConflicts.length})</span>
                    </>
                  }
                >
                  <ul className="flex flex-col gap-1.5 text-[0.8125rem] leading-snug">
                    {sample.overrideConflicts.map((c) => (
                      <li key={`${c.id}-${c.key}`}>
                        {c.title}: <code className={inlineCode}>{c.key}</code>{" "}
                        <span className="text-muted-foreground">
                          source {JSON.stringify(c.previous)} → {JSON.stringify(c.next)}, yours
                        </span>{" "}
                        {JSON.stringify(c.override)}
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              )}
              {warnings && warnings.total > 0 && (
                <Disclosure
                  summary={
                    <>
                      Warnings <span className="text-muted-foreground">({warnings.total})</span>
                    </>
                  }
                >
                  <ul className="flex flex-col gap-1.5 text-[0.8125rem] leading-snug">
                    {warnings.items.map((w, i) => (
                      <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <Badge variant="outline" className="h-5 px-1.5 font-mono text-xs">
                          {w.code}
                        </Badge>
                        <span className="min-w-0">
                          {w.table}
                          {w.column ? ` / ${w.column}` : ""}: {w.message}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              )}
            </div>
          )}
        </Section>
      )}

      <Section id="recent-runs" title="Recent runs" meta={runs && runs.length > 0 ? `Last ${runs.length}` : undefined}>
        <Table scrollLabel="Recent runs">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>#</TableHead>
              <TableHead>Started</TableHead>
              <TableHead>Trigger</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(runs ?? []).map((r) => (
              <TableRow key={r.id}>
                <TableCell>{r.id}</TableCell>
                <TableCell>
                  <LocalTime iso={r.started_at} />
                </TableCell>
                <TableCell>{syncTriggerLabel(r.trigger)}</TableCell>
                <TableCell>
                  {sentenceCase(r.mode)}
                  {r.forced ? " (forced)" : ""}
                </TableCell>
                <TableCell>
                  <SyncStatusBadge status={r.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </div>
  );
}
