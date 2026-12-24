import { dbError } from "@/lib/db-error";

const PAGE = 1000;

/** Reads past the API's 1,000-row cap. Order the query by something unique, or rows repeat or go missing. */
export async function paged<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw dbError(error);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}
