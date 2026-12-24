/** As pages receive them: a string, or an array when a name repeats. */
export type SearchParams = Record<string, string | string[] | undefined>;

export function toSearch(params: SearchParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) search.append(key, v);
  return search.toString();
}

export function fromSearch(search: URLSearchParams): SearchParams {
  return Object.fromEntries(
    [...new Set(search.keys())].map((key) => {
      const values = search.getAll(key);
      return [key, values.length > 1 ? values : values[0]];
    }),
  );
}

/** The distinct values of a param that repeats, holds commas, or is missing. */
export const listParam = (value: string | string[] | undefined): string[] => [
  ...new Set((Array.isArray(value) ? value : value ? value.split(",") : []).map((v) => v.trim()).filter(Boolean)),
];
