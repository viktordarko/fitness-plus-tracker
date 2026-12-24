import { HideModalities } from "@/components/workouts/hide-modalities";
import { getViewer } from "@/lib/auth";
import { filterOptions } from "@/lib/filters/options";
import { savedHidden } from "@/lib/hidden-modalities";

/** Reads the request: render it inside <Suspense>. */
export async function HideButton(props: { showAllHref?: string; hideAgainHref?: string; className?: string }) {
  const viewer = await getViewer();
  const saved = await savedHidden(viewer);
  const modalities = ((await filterOptions()).modalities ?? []).map(({ slug, name }) => ({ slug, name }));
  return (
    <HideModalities
      modalities={modalities}
      hidden={modalities.filter((m) => saved.includes(m.slug)).map((m) => m.slug)}
      signedIn={viewer !== null}
      {...props}
    />
  );
}
