import "server-only";
import { cookies } from "next/headers";
import type { Viewer } from "@/lib/auth";
import { parseSlugs } from "@/lib/filters/hidden";

/** Visitors only. A cookie, unlike the rest of their data, because the server builds the lists. */
const COOKIE = "hidden_modalities";

export async function savedHidden(viewer: Viewer | null): Promise<string[]> {
  return viewer ? viewer.hiddenModalities : parseSlugs((await cookies()).get(COOKIE)?.value);
}

/** For server actions. */
export async function saveVisitorHidden(slugs: string[]) {
  // Not document.cookie: Safari drops cookies set by scripts after a week.
  (await cookies()).set(COOKIE, slugs.join(","), {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: true,
  });
}
