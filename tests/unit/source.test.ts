import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { HttpSourceFetcher, readDtable } from "@/lib/sync/source";

const content = { format_version: 9, tables: [{ _id: "t1", name: "Strength", columns: [], rows: [] }] };

/** Forges an entry's uncompressed size in the central directory; fflate allocates that size up front. */
function declareSize(zip: Uint8Array, entry: number, size: number) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const records: number[] = [];
  for (let i = 0; i + 4 <= zip.byteLength; i++) if (view.getUint32(i, true) === 0x02014b50) records.push(i);
  const record = records[entry];
  if (record === undefined) throw new Error(`zip has no central directory entry ${entry}`);
  view.setUint32(record + 24, size, true);
}

/** Both names must have the same length. */
function renameEntry(zip: Uint8Array, from: string, to: string) {
  const [a, b] = [strToU8(from), strToU8(to)];
  for (let i = 0; i + a.length <= zip.byteLength; i++) if (a.every((byte, j) => zip[i + j] === byte)) zip.set(b, i);
  return zip;
}

describe("readDtable", () => {
  it("reads content.json from a .dtable zip", () => {
    const zip = zipSync({ "content.json": strToU8(JSON.stringify(content)), "assets/x.png": new Uint8Array([1, 2]) });
    expect(readDtable(zip).tables[0]?.name).toBe("Strength");
  });

  it("accepts plain JSON (fixtures)", () => {
    expect(readDtable(strToU8(JSON.stringify(content))).format_version).toBe(9);
  });

  it("rejects a zip without content.json or without tables", () => {
    expect(() => readDtable(zipSync({ "other.json": strToU8("{}") }))).toThrow(/no content.json/);
    expect(() => readDtable(strToU8('{"rows": []}'))).toThrow(/no tables/);
  });

  it("refuses a content.json whose declared size is huge, before inflating it", () => {
    const zip = zipSync({ "content.json": strToU8(JSON.stringify(content)) });
    declareSize(zip, 0, 1024 * 1024 * 1024);
    expect(() => readDtable(zip)).toThrow(/unexpectedly large/);
  });

  it("refuses a second content.json, so a zip can't make it inflate many", () => {
    const json = strToU8(JSON.stringify(content));
    const zip = renameEntry(zipSync({ "content.json": json, "contenu.json": json }), "contenu.json", "content.json");
    expect(() => readDtable(zip)).toThrow(/more than one content.json/);
  });

  it("reads only the root content.json and never inflates a nested one", () => {
    const zip = zipSync({
      "content.json": strToU8(JSON.stringify(content)),
      "asset/files/content.json": strToU8("{}"),
    });
    declareSize(zip, 1, 1024 * 1024 * 1024);
    expect(readDtable(zip).tables[0]?.name).toBe("Strength");
    expect(() => readDtable(zipSync({ "x/content.json": strToU8(JSON.stringify(content)) }))).toThrow(
      /no content.json/,
    );
  });
});

describe("HttpSourceFetcher", () => {
  it("downloads from the documented export URL", async () => {
    let requested = "";
    const fetcher = new HttpSourceFetcher((async (url: string) => {
      requested = url;
      return new Response(strToU8(JSON.stringify(content)), { status: 200 });
    }) as unknown as typeof fetch);
    const { bytes, info } = await fetcher.fetchBase("weekly");
    expect(requested).toBe("https://cloud.seatable.io/dtable/external-links/d08506897d274835bdab/download-zip/");
    expect(info).toMatchObject({ base: "weekly", origin: "http", bytes: bytes.byteLength });
  });

  it("fails on HTTP errors and oversized declared bodies", async () => {
    const notFound = new HttpSourceFetcher(async () => new Response("nope", { status: 404 }));
    await expect(notFound.fetchBase("weekly")).rejects.toThrow(/HTTP 404/);
    const huge = new HttpSourceFetcher(
      async () => new Response("x", { status: 200, headers: { "content-length": String(60 * 1024 * 1024) } }),
    );
    await expect(huge.fetchBase("programs")).rejects.toThrow(/cap/);
  });
});
