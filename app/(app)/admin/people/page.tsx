import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { requireAdmin } from "@/lib/auth";
import { dbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";
import { AdminHeader, ledgerList, ListSkeleton } from "../admin-ui";
import { PersonRow } from "./person-row";

export const metadata: Metadata = { title: "People" };

const ROLES = { all: "Everyone", trainer: "Trainers", guest: "Guests", coach: "Coaches" } as const;

export default function AdminPeoplePage({ searchParams }: PageProps<"/admin/people">) {
  return (
    <>
      <AdminHeader
        back={{ href: "/admin", label: "Admin" }}
        title="People"
        lede="Trainers, guests and coaches. Your edits survive syncs; workout titles keep the source wording."
      />
      <Suspense fallback={<ListSkeleton filters rows={8} />}>
        <People searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function People({ searchParams }: { searchParams: PageProps<"/admin/people">["searchParams"] }) {
  await requireAdmin();
  const params = await searchParams;
  const role = (
    typeof params.role === "string" && Object.hasOwn(ROLES, params.role) ? params.role : "all"
  ) as keyof typeof ROLES;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";

  const supabase = await createClient();
  let query = supabase
    .from("people")
    .select("id, slug, display_name, full_name, role, status, bio, workouts(count)")
    .order("display_name")
    .limit(500);
  if (role !== "all") query = query.eq("role", role);
  if (q)
    query = query.or(
      `display_name.ilike.%${q.replace(/[%_,()]/g, "")}%,full_name.ilike.%${q.replace(/[%_,()]/g, "")}%`,
    );
  const { data: people, error } = await query;
  if (error) throw dbError(error);

  return (
    <div className="flex flex-col gap-4">
      <form method="get" className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
        <Input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Find a person"
          aria-label="Find a person"
          className="col-span-2 sm:col-span-1"
        />
        <NativeSelect name="role" defaultValue={role} aria-label="Role">
          {Object.entries(ROLES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit">Show</Button>
      </form>
      <div className="flex flex-col gap-2.5">
        <p className="text-sm text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">{people.length.toLocaleString()}</span>{" "}
          {people.length === 1 ? "person" : "people"}
        </p>
        {people.length > 0 ? (
          <ul className={ledgerList}>
            {people.map((p) => (
              <PersonRow
                key={p.id}
                person={{
                  id: p.id,
                  slug: p.slug,
                  display_name: p.display_name,
                  full_name: p.full_name,
                  role: p.role,
                  status: p.status,
                  bio: p.bio,
                  workouts: p.workouts[0]?.count ?? 0,
                }}
              />
            ))}
          </ul>
        ) : (
          <EmptyState ruled title="Nobody matches" description="Try another name, or show everyone." />
        )}
      </div>
    </div>
  );
}
