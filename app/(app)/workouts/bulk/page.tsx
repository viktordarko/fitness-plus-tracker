import type { Metadata } from "next";
import { Suspense } from "react";
import { BackLink } from "@/components/back-link";
import { PageTitle } from "@/components/page-title";
import { Skeleton } from "@/components/ui/skeleton";
import { requireViewer } from "@/lib/auth";
import { dbError } from "@/lib/db-error";
import { filterFromSearchParams } from "@/lib/filters/workout-filter";
import { createVisitorClient } from "@/lib/supabase/catalog";
import { BulkForm, type BulkOptions } from "./bulk-form";

export const metadata: Metadata = { title: "Bulk check-off" };

export default function BulkPage({ searchParams }: PageProps<"/workouts/bulk">) {
  return (
    <div className="flex w-full max-w-2xl flex-col">
      <BackLink href="/workouts">Workouts</BackLink>
      <PageTitle className="mt-5.5">Bulk check-off</PageTitle>
      <p className="mt-3 max-w-[34em] text-[0.90625rem] leading-normal text-muted-foreground">
        Mark a whole series at once, for example Strength with Kyle, episodes 100–300. Preview first; you can undo it.
      </p>
      <Suspense fallback={<FormSkeleton />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/workouts/bulk">["searchParams"] }) {
  await requireViewer("/workouts/bulk");
  const filter = filterFromSearchParams(await searchParams);
  // The same for everybody, so members share the visitors' cached copy.
  const { data, error } = await createVisitorClient().rpc("filter_options");
  if (error) throw dbError(error);
  const { modalities = [], people = [] } = data as unknown as Partial<BulkOptions>;
  return (
    <BulkForm
      className="mt-7"
      options={{ modalities, people }}
      // Drops slugs the form doesn't list: they would filter invisibly.
      initial={{
        modality: modalities.find((m) => m.slug === filter.modality)?.slug,
        people: filter.people?.filter((slug) => people.some((p) => p.slug === slug)),
      }}
    />
  );
}

function FormSkeleton() {
  return (
    <div aria-hidden className="mt-7 flex flex-col gap-3">
      <div className="rule-top" />
      <Skeleton className="h-6 w-24" />
      <Skeleton className="h-11 w-full rounded-lg sm:w-80" />
      <Skeleton className="mt-1 h-11 w-full rounded-lg" />
      <div className="mt-4.5 rule-top" />
      <Skeleton className="h-6 w-20" />
      <Skeleton className="h-11 w-full rounded-lg" />
      <div className="flex flex-wrap gap-1.5">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-24 rounded-lg sm:h-9" />
        ))}
      </div>
    </div>
  );
}
