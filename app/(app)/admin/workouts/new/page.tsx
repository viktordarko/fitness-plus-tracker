import type { Metadata } from "next";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { AdminHeader, FormSkeleton } from "../../admin-ui";
import { loadEditorOptions } from "../data";
import { WorkoutEditor } from "../workout-editor";

export const metadata: Metadata = { title: "New workout" };

export default function NewWorkoutPage() {
  return (
    <>
      <AdminHeader
        back={{ href: "/admin/workouts", label: "Catalog" }}
        title="New workout"
        lede="For workouts the community catalog doesn't have yet. If it adds them later, the sync links them to this one and your values stay."
      />
      <Suspense fallback={<FormSkeleton />}>
        <Editor />
      </Suspense>
    </>
  );
}

async function Editor() {
  await requireAdmin();
  return <WorkoutEditor row={null} options={await loadEditorOptions()} />;
}
