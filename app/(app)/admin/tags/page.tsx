import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { requireAdmin } from "@/lib/auth";
import { dbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import { TAG_LABELS } from "@/lib/sync/tag-labels";
import { TAG_KINDS, type TagKind } from "@/lib/sync/types";
import { AdminHeader, ledgerList, ListSkeleton } from "../admin-ui";
import { TagRow } from "./tag-row";

export const metadata: Metadata = { title: "Tags" };

const SORTS = { uses: "Most used", label: "A–Z", rare: "Least used" } as const;

export default function AdminTagsPage({ searchParams }: PageProps<"/admin/tags">) {
  return (
    <>
      <AdminHeader
        back={{ href: "/admin", label: "Admin" }}
        title="Tags"
        lede="Rename a label, merge duplicate spellings, or map extra source spellings (aliases). All of it survives syncs."
      />
      <Suspense fallback={<ListSkeleton filters rows={8} />}>
        <Tags searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Tags({ searchParams }: { searchParams: PageProps<"/admin/tags">["searchParams"] }) {
  await requireAdmin();
  const params = await searchParams;
  const kind: TagKind =
    typeof params.kind === "string" && (TAG_KINDS as readonly string[]).includes(params.kind)
      ? (params.kind as TagKind)
      : "equipment";
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const sort = (
    typeof params.sort === "string" && Object.hasOwn(SORTS, params.sort) ? params.sort : "uses"
  ) as keyof typeof SORTS;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tags")
    .select("id, slug, label, workout_tags(count), tag_aliases(source_value)")
    .eq("kind", kind)
    .order("label")
    .limit(1000);
  if (error) throw dbError(error);

  const all = data.map((t) => ({
    id: t.id,
    slug: t.slug,
    label: t.label,
    uses: t.workout_tags[0]?.count ?? 0,
    aliases: t.tag_aliases.map((a) => a.source_value).sort(),
  }));
  const needle = q.toLowerCase();
  const tags = all
    .filter((t) => !needle || t.label.toLowerCase().includes(needle) || t.aliases.some((a) => a.includes(needle)))
    .sort(
      (a, b) =>
        (sort === "label" ? 0 : sort === "uses" ? b.uses - a.uses : a.uses - b.uses) || a.label.localeCompare(b.label),
    );
  const datalistId = `tag-labels-${kind}`;

  return (
    <div className="flex flex-col gap-4">
      <form
        method="get"
        className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[11rem_minmax(0,1fr)_9.5rem_auto]"
      >
        <NativeSelect name="kind" defaultValue={kind} aria-label="Tag kind" className="col-span-2 sm:col-span-1">
          {TAG_KINDS.map((k) => (
            <option key={k} value={k}>
              {TAG_LABELS[k]}
            </option>
          ))}
        </NativeSelect>
        <Input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Find a tag or alias"
          aria-label="Find a tag or alias"
          className="col-span-2 sm:col-span-1"
        />
        <NativeSelect name="sort" defaultValue={sort} aria-label="Sort">
          {Object.entries(SORTS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit">Show</Button>
      </form>
      <div className="flex flex-col gap-2.5">
        <p className="text-sm text-muted-foreground tabular-nums">
          {tags.length === all.length ? (
            <>
              <span className="font-semibold text-foreground">{all.length}</span> tags
            </>
          ) : (
            <>
              <span className="font-semibold text-foreground">{tags.length}</span> of {all.length} tags
            </>
          )}
        </p>
        <datalist id={datalistId}>
          {all.map((t) => (
            <option key={t.id} value={t.label} />
          ))}
        </datalist>
        {tags.length > 0 ? (
          <ul className={ledgerList}>
            {tags.map((t) => (
              <TagRow key={t.id} kind={kind} tag={t} datalistId={datalistId} />
            ))}
          </ul>
        ) : (
          <EmptyState ruled title="No tags match" description="Try another spelling, or another kind." />
        )}
      </div>
    </div>
  );
}
