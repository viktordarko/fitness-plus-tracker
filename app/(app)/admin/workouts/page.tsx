import { CircleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { ModalityMark } from "@/components/modality-mark";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { requireAdmin } from "@/lib/auth";
import { formatDay } from "@/lib/dates";
import { dbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { AdminHeader, ledgerList, ListSkeleton, rowLink, rowMeta, rowTitle } from "../admin-ui";
import { GoneActions } from "./gone-actions";

export const metadata: Metadata = { title: "Catalog" };

type Params = PageProps<"/admin/workouts">["searchParams"];

export default function AdminWorkoutsPage({ searchParams }: PageProps<"/admin/workouts">) {
  return (
    <>
      <AdminHeader
        back={{ href: "/admin", label: "Admin" }}
        title="Catalog"
        action={
          <ButtonLink href="/admin/workouts/new" size="sm" className="max-sm:tap-target">
            New workout
          </ButtonLink>
        }
      />
      <Suspense fallback={<ListSkeleton filters rows={10} />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const VIEWS = {
  all: "All",
  edited: "Edited by you",
  manual: "Added manually",
  missing: "Gone from source",
  archived: "Archived",
  no_person: "Missing trainer",
  no_details: "Missing details",
  no_apple_id: "Missing Apple id",
} as const;

async function Results({ searchParams }: { searchParams: Params }) {
  await requireAdmin();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 200) : "";
  const view = (
    typeof params.view === "string" && Object.hasOwn(VIEWS, params.view) ? params.view : "all"
  ) as keyof typeof VIEWS;

  const supabase = await createClient();
  let query = supabase
    .from("workouts")
    .select(
      "id, title, release_date, episode, source, overrides, archived, source_missing_at, source_missing_reviewed_at, modalities!inner(name, slug, has_trainer)",
    )
    .limit(100);
  if (q) query = query.textSearch("search_tsv", q, { type: "websearch", config: "english" });
  if (view === "edited") query = query.neq("overrides", "{}").eq("source", "seatable");
  if (view === "manual") query = query.eq("source", "manual");
  if (view === "missing")
    query = query
      .not("source_missing_at", "is", null)
      // Those to check first.
      .order("archived")
      .order("source_missing_reviewed_at", { ascending: false, nullsFirst: true });
  if (view === "archived") query = query.eq("archived", true);
  // Must match admin_data_issues(): visible rows only.
  if (view === "no_person" || view === "no_details" || view === "no_apple_id") query = query.eq("archived", false);
  if (view === "no_person") query = query.is("person_id", null).eq("modalities.has_trainer", true);
  if (view === "no_details") query = query.is("description", null).eq("detail_sections", "[]");
  if (view === "no_apple_id") query = query.is("apple_id", null);
  const { data: rows, error } = await query.order("release_date", { ascending: false, nullsFirst: false }).order("id");
  if (error) throw dbError(error);

  return (
    <div className="flex flex-col gap-4">
      <form method="get" className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_13rem_auto]">
        <Input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Search the catalog"
          aria-label="Search the catalog"
          className="col-span-2 sm:col-span-1"
        />
        <NativeSelect name="view" defaultValue={view} aria-label="Show">
          {Object.entries(VIEWS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit">Search</Button>
      </form>
      {view === "missing" && (
        <p className="max-w-[40em] text-sm leading-normal text-pretty text-muted-foreground">
          The community tables no longer list these workouts. They stay in the lists and stats until you hide or delete
          them. One that somebody ticked, rated or wrote about can only be hidden.
        </p>
      )}
      {rows && rows.length > 0 ? (
        <ul className={ledgerList}>
          {rows.map((w) => (
            <li key={w.id} className={cn(view === "missing" && "pb-3")}>
              <Link href={`/admin/workouts/${w.id}`} className={cn("flex items-center gap-3 py-3", rowLink)}>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className={cn("truncate", rowTitle)}>{w.title}</span>
                  <span
                    className={cn("meta-dots flex min-w-0 items-center overflow-hidden whitespace-nowrap", rowMeta)}
                  >
                    {w.modalities?.name && <ModalityMark slug={w.modalities.slug} name={w.modalities.name} />}
                    {w.episode !== null && <span className="shrink-0">Ep {w.episode}</span>}
                    {w.release_date && <span className="min-w-0 truncate">{formatDay(w.release_date)}</span>}
                  </span>
                </span>
                <span className="flex max-w-[45%] shrink-0 flex-wrap justify-end gap-1">
                  {w.source === "manual" && <Badge variant="outline">Manual</Badge>}
                  {w.source === "seatable" && Object.keys((w.overrides as object) ?? {}).length > 0 && (
                    <Badge variant="secondary">Edited</Badge>
                  )}
                  {w.source_missing_at && !w.archived && !w.source_missing_reviewed_at && (
                    <Badge variant="destructive">
                      <CircleAlertIcon aria-hidden data-icon="inline-start" />
                      {view === "missing" ? "To check" : "Gone from source"}
                    </Badge>
                  )}
                  {w.source_missing_at && !w.archived && w.source_missing_reviewed_at && (
                    <Badge variant="outline">Kept</Badge>
                  )}
                  {w.archived && <Badge variant="outline">Archived</Badge>}
                </span>
              </Link>
              {view === "missing" && (
                <GoneActions
                  id={w.id}
                  title={w.title}
                  canKeep={!w.archived && !w.source_missing_reviewed_at}
                  canHide={!w.archived}
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState ruled title="Nothing found" description="Try other words, or another view." />
      )}
      {rows?.length === 100 && (
        <p className="text-[0.78125rem] text-muted-foreground">
          Showing the first 100. Narrow the search to see others.
        </p>
      )}
    </div>
  );
}
