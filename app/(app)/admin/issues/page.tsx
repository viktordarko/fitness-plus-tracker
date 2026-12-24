import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ModalityMark } from "@/components/modality-mark";
import { Section } from "@/components/section-heading";
import { StatFigure, StatLedger } from "@/components/stat-figure";
import { metaLink, textLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { dbError } from "@/lib/db-error";
import { slugFromModalityName } from "@/lib/modality";
import { createClient } from "@/lib/supabase/server";
import { tagKindLabel } from "@/lib/sync/tag-labels";
import { cn } from "@/lib/utils";
import { AdminHeader, Count, ListSkeleton } from "../admin-ui";

export const metadata: Metadata = { title: "Data issues" };

interface DataIssues {
  duplicates: Array<{ modality: string; person: string | null; episode: number; release_date: string; ids: string[] }>;
  episode_reused: Array<{ modality: string; person: string | null; episode: number; dates: string[]; ids: string[] }>;
  single_use_tags: Array<{ id: string; kind: string; label: string }>;
  unused_tags: number;
  no_person: number;
  no_details: number;
  no_apple_id: number;
}

export default function AdminIssuesPage() {
  return (
    <>
      <AdminHeader
        back={{ href: "/admin", label: "Admin" }}
        title="Data issues"
        lede="Things in the catalog worth a look. Fixes you make in the editor or on the tags page survive syncs."
      />
      <Suspense fallback={<IssuesSkeleton />}>
        <Issues />
      </Suspense>
    </>
  );
}

function IssuesSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-8">
      <div className="grid grid-cols-2 border-b rule-top sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 py-3 pr-4">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-10 w-12" />
          </div>
        ))}
      </div>
      <ListSkeleton rows={4} />
    </div>
  );
}

function IssueLabel({
  modality,
  person,
  episode,
  date,
}: {
  modality: string;
  person: string | null;
  episode: number;
  date?: string;
}) {
  return (
    <span className="meta-dots flex min-w-0 flex-1 flex-wrap items-center text-[0.90625rem] leading-snug tabular-nums">
      <ModalityMark slug={slugFromModalityName(modality)} name={modality} className="font-medium" />
      {person ? <span>{person}</span> : <span className="text-muted-foreground">no trainer</span>}
      <span>Ep {episode}</span>
      {date && <span>{formatDay(date)}</span>}
    </span>
  );
}

async function Issues() {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_data_issues");
  if (error) throw dbError(error);
  const issues = data as unknown as DataIssues;

  const counts = [
    { label: "Missing trainer", value: issues.no_person, href: "/admin/workouts?view=no_person" },
    { label: "No description or details", value: issues.no_details, href: "/admin/workouts?view=no_details" },
    { label: "No Apple id", value: issues.no_apple_id, href: "/admin/workouts?view=no_apple_id" },
    { label: "Unused tags", value: issues.unused_tags, href: "/admin/tags?sort=rare" },
  ];
  const singleByKind = Map.groupBy(issues.single_use_tags, (t) => t.kind);

  return (
    <div className="flex flex-col gap-8">
      <StatLedger as="ul" aria-label="Issue counts">
        {counts.map((c) => (
          <li key={c.label} className="flex min-w-0">
            <Link
              href={c.href}
              className="group flex min-w-0 flex-1 rounded-sm focus-ring focus-visible:outline-offset-0"
            >
              <StatFigure
                className="flex-1"
                label={
                  <span className="underline decoration-current decoration-1 underline-offset-3 transition-colors group-hover:text-foreground">
                    {c.label}
                  </span>
                }
                value={<Count value={c.value} />}
              />
            </Link>
          </li>
        ))}
      </StatLedger>

      <IssueList
        id="duplicates"
        title="Duplicates"
        count={issues.duplicates.length}
        hint="Same modality, trainer, episode and release date. Archive the extra copy."
      >
        {issues.duplicates.map((d) => (
          <li key={d.ids.join()} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <IssueLabel modality={d.modality} person={d.person} episode={d.episode} date={d.release_date} />
            <span className="flex flex-wrap gap-x-3 text-[0.8125rem]">
              {d.ids.map((id, i) => (
                <Link key={id} href={`/admin/workouts/${id}`} className={cn(textLink, "max-sm:tap-target")}>
                  copy {i + 1}
                </Link>
              ))}
            </span>
          </li>
        ))}
      </IssueList>

      <IssueList
        id="episode-reused"
        title="Episode number used twice"
        count={issues.episode_reused.length}
        hint="Same trainer and episode on different dates: usually a typo in one of them. Some are real (re-releases)."
      >
        {issues.episode_reused.map((d) => (
          <li key={d.ids.join()} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <IssueLabel modality={d.modality} person={d.person} episode={d.episode} />
            <span className="flex flex-wrap gap-x-3 text-[0.8125rem] tabular-nums">
              {d.ids.map((id, i) => (
                <Link key={id} href={`/admin/workouts/${id}`} className={cn(textLink, "max-sm:tap-target")}>
                  {d.dates[i] ? formatDay(d.dates[i]) : "no date"}
                </Link>
              ))}
            </span>
          </li>
        ))}
      </IssueList>

      <IssueList
        id="single-use-tags"
        title="Tags used once"
        count={issues.single_use_tags.length}
        hint="Often a typo of a common tag. Merge them on the tags page."
      >
        {[...singleByKind.entries()].map(([kind, tags]) => (
          <li
            key={kind}
            className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 py-3 sm:grid-cols-[9rem_minmax(0,1fr)]"
          >
            <span className="pt-0.75 text-[0.84375rem] leading-snug text-muted-foreground">{tagKindLabel(kind)}</span>
            {/* overflow-visible lets tap-target's ::after extend past the badge; the gaps keep hit areas apart. */}
            <span className="flex flex-wrap gap-1.5 max-sm:gap-x-2 max-sm:gap-y-5">
              {tags.map((t) => (
                <Badge
                  key={t.id}
                  variant="secondary"
                  className="h-auto min-h-6 max-w-full self-start py-px whitespace-normal max-sm:tap-target max-sm:overflow-visible"
                  render={<Link href={`/admin/tags?kind=${kind}&q=${encodeURIComponent(t.label)}`} />}
                >
                  {t.label}
                </Badge>
              ))}
            </span>
          </li>
        ))}
      </IssueList>

      <p className="text-[0.84375rem] leading-normal text-muted-foreground">
        Unknown source columns and values, and your edits whose source value changed, are listed with each run on the{" "}
        <Link href="/admin/sync" className={metaLink}>
          sync page
        </Link>
        .
      </p>
    </div>
  );
}

function IssueList({
  id,
  title,
  count,
  hint,
  children,
}: {
  id: string;
  title: string;
  count: number;
  hint: string;
  children: React.ReactNode[];
}) {
  return (
    <Section id={id} title={title} meta={count.toLocaleString()}>
      <p className="-mt-1 max-w-[40em] text-[0.84375rem] leading-snug text-muted-foreground">{hint}</p>
      {count > 0 ? (
        <ul className="flex flex-col divide-y border-y">{children}</ul>
      ) : (
        <p className="border-t pt-3 text-[0.84375rem] text-muted-foreground">Nothing here.</p>
      )}
    </Section>
  );
}
