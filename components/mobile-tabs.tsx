"use client";

import { cn } from "cn";
import { BarChart3Icon, DumbbellIcon, HistoryIcon, ListChecksIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { isCurrentSection, NAV_ITEMS, type NavHref } from "./nav-items";

const ICONS: Record<NavHref, LucideIcon> = {
  "/workouts": DumbbellIcon,
  "/programs": ListChecksIcon,
  "/stats": BarChart3Icon,
  "/activity": HistoryIcon,
};

/**
 * z-40 keeps it above the sticky week headers (z-30).
 * The current tab's mark is a border, not a fill, so forced-colours mode keeps it.
 */
export function MobileTabs() {
  // The prerendered shell has no current tab; the URL-aware bar streams in.
  return (
    <Suspense fallback={<TabBar pathname={null} />}>
      <CurrentTabBar />
    </Suspense>
  );
}

function CurrentTabBar() {
  return <TabBar pathname={usePathname()} />;
}

function TabBar({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] sm:hidden"
    >
      <ul className="mx-auto grid h-[calc(var(--app-tabbar-h)-1px)] max-w-md grid-cols-4">
        {NAV_ITEMS.map(({ href, label }) => {
          const Icon = ICONS[href];
          const active = isCurrentSection(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-full flex-col items-center justify-center gap-0.75 rounded-sm text-[0.6875rem] leading-none focus-ring-inset",
                  active
                    ? "font-semibold text-foreground before:absolute before:-top-px before:left-1/2 before:h-0.5 before:w-7 before:-translate-x-1/2 before:border-t-2 before:border-foreground"
                    : "font-medium text-muted-foreground",
                )}
              >
                <Icon className="size-5.75" strokeWidth={1.75} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
