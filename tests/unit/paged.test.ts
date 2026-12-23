import { describe, expect, it } from "vitest";
import { paged } from "@/lib/admin/paged";

const table = (size: number) => Array.from({ length: size }, (_, i) => i);

describe("paged", () => {
  it.each([0, 999, 1000, 2500])("loads all %i rows in blocks of 1,000", async (size) => {
    const rows = await paged(async (from, to) => {
      expect(to - from).toBe(999);
      return { data: table(size).slice(from, to + 1), error: null };
    });
    expect(rows).toEqual(table(size));
  });

  it("throws a database error instead of returning part of the rows", async () => {
    const page = async (from: number) =>
      from === 0 ? { data: table(1000), error: null } : { data: null, error: { message: "timeout" } };
    await expect(paged(page)).rejects.toThrow("timeout");
  });
});
