import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { AUTH_OUTAGE_HEADER, isAuthOutage } from "@/lib/auth-outage";

const PUBLIC_PATHS = ["/", "/login", "/about"];
/** Signed-out visitors can open every other page. */
const MEMBER_PATHS = ["/admin", "/workouts/bulk"];
const SESSION_COOKIE = /^sb-.+-auth-token(\.\d+)?$/;

/** Session refresh and sign-in redirects only: every page, route handler and server action checks auth itself. */
export async function proxy(request: NextRequest) {
  const originalHeaders = new Headers(request.headers);
  const hadSession = request.cookies.getAll().some(({ name }) => SESSION_COOKIE.test(name));
  let response = NextResponse.next({ request });
  // No-store headers, so a CDN never caches session cookies. The client passes them only with its first cookie write:
  // keep them for later writes and the redirect.
  const sessionHeaders: Record<string, string> = {};

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          Object.assign(sessionHeaders, headers);
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
          for (const [key, value] of Object.entries(sessionHeaders)) response.headers.set(key, value);
        },
      },
    },
  );

  // Validates the JWT and refreshes it when needed. Don't run code between client creation and this.
  const { data, error } = await supabase.auth.getClaims();
  // An outage isn't signed out: no redirect, and the page's own check shows "Try again". Keep the original cookies:
  // the client drops the session after some of these errors (a rate-limited refresh, say).
  if (isAuthOutage(error)) {
    originalHeaders.set(AUTH_OUTAGE_HEADER, "1");
    return NextResponse.next({ request: { headers: originalHeaders } });
  }
  const signedIn = Boolean(data?.claims?.sub);

  const path = request.nextUrl.pathname;
  const isMemberPage = MEMBER_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  // Server actions and route handlers must reach their own auth check: a redirect would be followed to /login and give
  // the caller an empty result instead of their error.
  const isNavigation =
    (request.method === "GET" || request.method === "HEAD") &&
    !request.headers.has("next-action") &&
    !path.startsWith("/api/");
  // When a session has just ended, ask for a new one: browsing on as a visitor, the member's ticks would stay local.
  const sessionEnded = hadSession && !PUBLIC_PATHS.includes(path);
  if (!signedIn && isNavigation && (isMemberPage || sessionEnded)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (path !== "/") url.searchParams.set("next", `${path}${request.nextUrl.search}`);
    const redirect = NextResponse.redirect(url);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    for (const [key, value] of Object.entries(sessionHeaders)) redirect.headers.set(key, value);
    return redirect;
  }
  // Cookies that Auth rejects but doesn't clear would send a visitor back to /login from every page.
  if (!signedIn && isNavigation && path === "/login") {
    for (const { name } of request.cookies.getAll()) if (SESSION_COOKIE.test(name)) response.cookies.delete(name);
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
