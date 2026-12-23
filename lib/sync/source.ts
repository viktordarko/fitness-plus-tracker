import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import { downloadUrl, type SourceBase } from "./config";
import type { SeaTableContent } from "./seatable-types";

export const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
export const DOWNLOAD_TIMEOUT_MS = 60_000;

export interface SourceFetcher {
  fetchBase(base: SourceBase): Promise<{ bytes: Uint8Array; info: SourceInfo }>;
}

export interface SourceInfo {
  base: SourceBase;
  origin: "http" | "file";
  bytes: number;
  fetchedAt: string;
  etag?: string | null;
  lastModified?: string | null;
}

export class HttpSourceFetcher implements SourceFetcher {
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async fetchBase(base: SourceBase) {
    const url = downloadUrl(base);
    const response = await this.fetchImpl(url, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      headers: { "user-agent": "fitness-plus-tracker (personal catalog sync)" },
      redirect: "follow",
      cache: "no-store",
    });
    if (!response.ok || !response.body) {
      throw new Error(`SeaTable download for "${base}" failed with HTTP ${response.status}.`);
    }
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > MAX_DOWNLOAD_BYTES) {
      throw new Error(`SeaTable export for "${base}" is ${declared} bytes, over the ${MAX_DOWNLOAD_BYTES} byte cap.`);
    }
    const bytes = await readCapped(response.body, MAX_DOWNLOAD_BYTES);
    return {
      bytes,
      info: {
        base,
        origin: "http" as const,
        bytes: bytes.byteLength,
        fetchedAt: new Date().toISOString(),
        etag: response.headers.get("etag"),
        lastModified: response.headers.get("last-modified"),
      },
    };
  }
}

export class FileSourceFetcher implements SourceFetcher {
  constructor(private readonly paths: Partial<Record<SourceBase, string>>) {}

  async fetchBase(base: SourceBase) {
    const path = this.paths[base];
    if (!path) throw new Error(`No local export configured for "${base}".`);
    const bytes = new Uint8Array(await readFile(path));
    return {
      bytes,
      info: { base, origin: "file" as const, bytes: bytes.byteLength, fetchedAt: new Date().toISOString() },
    };
  }
}

async function readCapped(body: ReadableStream<Uint8Array>, cap: number): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      throw new Error(`SeaTable export exceeded the ${cap} byte cap.`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Reads a .dtable export (a zip with a content.json) or plain JSON (fixtures). */
export function readDtable(bytes: Uint8Array): SeaTableContent {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const json = isZip ? extractContentJson(bytes) : strFromU8(bytes);
  const content = JSON.parse(json) as SeaTableContent;
  if (!content || !Array.isArray(content.tables)) {
    throw new Error("SeaTable export has no tables array; the export format may have changed.");
  }
  return content;
}

function extractContentJson(bytes: Uint8Array): string {
  // fflate allocates the size each accepted entry declares, so accept one entry and refuse a huge one up front.
  // Match the root name exactly: uploaded attachments under asset/ keep their own names.
  let seen = false;
  const files = unzipSync(bytes, {
    filter: (file) => {
      if (file.name !== "content.json") return false;
      if (seen) throw new Error("SeaTable export zip has more than one content.json.");
      seen = true;
      if (file.originalSize > MAX_DOWNLOAD_BYTES * 4) throw new Error("content.json is unexpectedly large.");
      return true;
    },
  });
  const data = files["content.json"];
  if (!data) throw new Error("SeaTable export zip has no content.json.");
  if (data.byteLength > MAX_DOWNLOAD_BYTES * 4) throw new Error("content.json is unexpectedly large.");
  return strFromU8(data);
}
