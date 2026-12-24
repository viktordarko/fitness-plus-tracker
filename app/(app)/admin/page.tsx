import { ChevronRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Section } from "@/components/section-heading";
import { countToCheck } from "@/lib/admin/gone-from-source";
import { requireAdmin } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { dbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { AdminHeader, ListSkeleton, rowLink, rowMeta, rowTitle, SyncStatusBadge } from "./admin-ui";

export const metadata: Metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <>
      <AdminHeader title="Admin" />
      <Suspense fallback={<ListSkeleton rows={8} />}>
        <Overview />
      </Suspense>
    </>
  );
}

interface AdminLink {
  href: string;
  title: string;
  detail: ReactNode;
  badge?: string;
}

function Figure({ value }: { value: number | null }) {
  return <span className="font-semibold text-foreground">{(value ?? 0).toLocaleString()}</span>;
}

async function Overview() {
  await requireAdmin();
  const supabase = await createClient();
  const [lastSync, edited, manual, missing, toCheck] = await Promise.all([
    supabase
      .from("sync_runs")
      .select("id, status, started_at")
      // A later preview must not hide a run that needs review.
      .eq("mode", "apply")
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("workouts")
      .select("id", { count: "exact", head: true })
      .eq("source", "seatable")
      .neq("overrides", "{}"),
    supabase.from("workouts").select("id", { count: "exact", head: true }).eq("source", "manual"),
    supabase.from("workouts").select("id", { count: "exact", head: true }).not("source_missing_at", "is", null),
    countToCheck(),
  ]);
  for (const { error } of [lastSync, edited, manual, missing]) if (error) throw dbError(error);
  const lastRun = lastSync.data;
  const catalog: AdminLink[] = [
    {
      href: "/admin/sync",
      title: "Catalog sync",
      detail: lastRun ? (
        <span className="meta-dots">
          <span>Last sync #{lastRun.id}</span>
          <span>{formatDay(lastRun.started_at)}</span>
        </span>
      ) : (
        "Never synced"
      ),
      badge: lastRun?.status,
    },
    {
      href: "/admin/workouts?view=edited",
      title: "Edited workouts",
      detail: (
        <>
          <Figure value={edited.count} /> with your changes
        </>
      ),
    },
    {
      href: "/admin/workouts?view=manual",
      title: "Manual workouts",
      detail: (
        <>
          <Figure value={manual.count} /> added by hand
        </>
      ),
    },
    {
      href: "/admin/workouts?view=missing",
      title: "Gone from source",
      detail: (
        <>
          <Figure value={missing.count} /> no longer in the source
          {toCheck > 0 && (
            <>
              , <Figure value={toCheck} /> to check
            </>
          )}
        </>
      ),
      badge: toCheck > 0 ? "needs_review" : undefined,
    },
    { href: "/admin/workouts", title: "Browse and edit the catalog", detail: "Search, edit, add" },
  ];
  const data: AdminLink[] = [
    { href: "/admin/issues", title: "Data issues", detail: "Duplicates, typos, missing details" },
    { href: "/admin/people", title: "People", detail: "Trainers, guests and coaches" },
    { href: "/admin/tags", title: "Tags", detail: "Rename, merge, aliases" },
  ];
  return (
    <div className="grid gap-8 sm:grid-cols-2 sm:gap-x-10">
      <LinkSection id="admin-catalog" title="Catalog" links={catalog} />
      <LinkSection id="admin-data" title="Data" links={data} />
    </div>
  );
}

function LinkSection({ id, title, links }: { id: string; title: string; links: AdminLink[] }) {
  return (
    <Section id={id} title={title} className="gap-1 self-start">
      <ul className="flex flex-col divide-y border-b">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className={cn("group flex items-center gap-3 py-3", rowLink)}>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className={rowTitle}>{l.title}</span>
                <span className={rowMeta}>{l.detail}</span>
              </span>
              {l.badge && <SyncStatusBadge status={l.badge} />}
              <ChevronRightIcon
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                strokeWidth={1.75}
              />
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
