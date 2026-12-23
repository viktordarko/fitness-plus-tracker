import { Suspense } from "react";
import { PageViewer } from "@/components/viewer-sync";
import { getViewer } from "@/lib/auth";

async function Check() {
  return <PageViewer id={(await getViewer())?.id ?? null} />;
}

/** On every page that signed-out visitors can open. */
export function ViewerCheck() {
  return (
    <Suspense>
      <Check />
    </Suspense>
  );
}
