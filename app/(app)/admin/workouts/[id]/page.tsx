import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { BackLink } from "@/components/back-link";
import { PageTitle } from "@/components/page-title";
import { textLink } from "@/components/text-link";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth";
import { FormSkeleton } from "../../admin-ui";
import { loadEditorOptions, loadEditorRow } from "../data";
import { WorkoutEditor } from "../workout-editor";

export const metadata: Metadata = { title: "Edit workout" };

export default function EditWorkoutPage({ params }: PageProps<"/admin/workouts/[id]">) {
  return (
    <>
      <BackLink href="/admin/workouts" className="mb-1.5">
        Catalog
      </BackLink>
      <Suspense
        fallback={
          <>
            <Skeleton aria-hidden className="h-8.5 w-56" />
            <FormSkeleton />
          </>
        }
      >
        <Editor params={params} />
      </Suspense>
    </>
  );
}

async function Editor({ params }: { params: PageProps<"/admin/workouts/[id]">["params"] }) {
  await requireAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [row, options] = await Promise.all([loadEditorRow(id), loadEditorOptions()]);
  if (!row) notFound();
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <PageTitle>Edit workout</PageTitle>
        <Link href={`/workouts/${row.id}`} className={`text-[0.90625rem] ${textLink} max-sm:tap-target`}>
          View
        </Link>
      </div>
      <WorkoutEditor key={row.id} row={row} options={options} />
    </>
  );
}
