import { DURATION_PATTERN } from "./config";
import type { SeaTableLongText } from "./seatable-types";

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text === "" ? null : text;
}

export function longText(value: unknown): string | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return cleanText((value as SeaTableLongText).text);
  }
  return cleanText(value);
}

export function parseDurationMinutes(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== "string") return null;
  const match = DURATION_PATTERN.exec(value);
  return match ? Number(match[1]) : null;
}

/** "2026-11-30 00:00" -> "2026-11-30". */
export function parseDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) {
    return null;
  }
  return `${y}-${m}-${d}`;
}

/** Numbers in most tables, auto-number strings ("12") in Time to Walk/Run. */
export function parseEpisode(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

export function appleIdFromLink(link: string | null): string | null {
  if (!link) return null;
  const match = /fitness\.apple\.com\/[a-z]{2}\/workout\/[^/?#]+\/(\d+)/i.exec(link);
  return match?.[1] ?? null;
}

export function normalizeUrl(value: unknown): string | null {
  const text = cleanText(value);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function firstImage(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const url = normalizeUrl(item);
      if (url) return url;
    }
  }
  return null;
}

export function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

/** "2 Heavy", "Bodyweight", "2h" or '2 "You can curl and press"'. A longer number is a weight ("30 lb"). */
export function parseDumbbell(value: string): { count: number | null; label: string } | null {
  const text = value.trim();
  if (!text) return null;
  const match = /^(\d)(?!\d)\s*(.*)$/.exec(text);
  if (!match) return { count: null, label: text };
  const count = Number(match[1]);
  const rest = (match[2] ?? "").replace(/^["“]|["”]$/g, "").trim();
  return { count, label: rest === "" ? "Unspecified" : rest };
}

export function jsonEqual(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

export function stableStringify(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}
