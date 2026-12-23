export const NAV_ITEMS = [
  { href: "/workouts", label: "Workouts" },
  { href: "/programs", label: "Programs" },
  { href: "/stats", label: "Stats" },
  { href: "/activity", label: "Activity" },
] as const;

export type NavHref = (typeof NAV_ITEMS)[number]["href"];

export function isCurrentSection(pathname: string | null, href: string): boolean {
  return pathname !== null && (pathname === href || pathname.startsWith(`${href}/`));
}

export const ADMIN_HREF = "/admin";

/** Shared by the server layout and client links, so keep this module free of "use client". */
export const headerLinkClass = "h-11 px-2 text-sm font-medium text-muted-foreground hover:text-foreground sm:h-8";
