import "server-only";
import { cache } from "react";
import type { FilterStripOption } from "@/components/filter-strip";
import { dbError } from "@/lib/db-error";
import type { FilterOptions } from "@/lib/filters/applied";
import { createVisitorClient } from "@/lib/supabase/catalog";

/** The same for everybody, so members share the visitors' cached copy: every tick renders the filters again. */
export const filterOptions = cache(async (): Promise<FilterOptions> => {
  const { data, error } = await createVisitorClient().rpc("filter_options");
  if (error) throw dbError(error);
  return data as unknown as FilterOptions;
});

/** Hidden modalities stay on offer: choosing one is how to see it. */
export function modalityChoices({ modalities = [] }: FilterOptions, hidden: string[]): FilterStripOption[] {
  return [
    { value: "", label: "All modalities", short: "All" },
    ...modalities.map((m) => ({
      value: m.slug,
      label: hidden.includes(m.slug) ? `${m.name} (hidden)` : m.name,
      short: m.name,
      modalitySlug: m.slug,
    })),
  ];
}
