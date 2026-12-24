"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ADMIN_HREF, headerLinkClass, isCurrentSection, NAV_ITEMS } from "./nav-items";

/** A border, not a fill: forced-colours mode drops author backgrounds. */
const currentRule = "after:absolute after:-bottom-px after:h-0.5 after:border-b-2 after:border-foreground";

export function HeaderNav({ className }: { className?: string }) {
  // The prerendered shell has no current link; the URL-aware list streams in.
  return (
    <Suspense fallback={<NavLinks pathname={null} className={className} />}>
      <CurrentNavLinks className={className} />
    </Suspense>
  );
}

function CurrentNavLinks({ className }: { className?: string }) {
  return <NavLinks pathname={usePathname()} className={className} />;
}

function NavLinks({ pathname, className }: { pathname: string | null; className?: string }) {
  return (
    <ul className={cn("h-full items-stretch gap-1", className)}>
      {NAV_ITEMS.map(({ href, label }) => {
        const current = isCurrentSection(pathname, href);
        return (
          <li key={href} className="flex">
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "relative flex items-center rounded-sm px-3 text-[0.90625rem] font-medium text-muted-foreground focus-ring-inset transition-colors hover:text-foreground",
                current && cn("font-semibold text-foreground after:inset-x-3", currentRule),
              )}
            >
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Render it only for admins, in a full-height flex parent, so the current rule lands on the header's edge. */
export function HeaderAdminLink({ badge }: { badge?: ReactNode }) {
  return (
    <Suspense fallback={<AdminLink current={false} badge={badge} />}>
      <CurrentAdminLink badge={badge} />
    </Suspense>
  );
}

function CurrentAdminLink({ badge }: { badge?: ReactNode }) {
  return <AdminLink current={isCurrentSection(usePathname(), ADMIN_HREF)} badge={badge} />;
}

function AdminLink({ current, badge }: { current: boolean; badge?: ReactNode }) {
  return (
    <span
      className={cn(
        "relative flex h-full items-center",
        current && cn(currentRule, "after:inset-x-2 max-sm:after:hidden"),
      )}
    >
      <ButtonLink
        href={ADMIN_HREF}
        aria-current={current ? "page" : undefined}
        size="sm"
        variant="ghost"
        className={cn(headerLinkClass, current && "font-semibold text-foreground")}
      >
        Admin
        {badge}
      </ButtonLink>
    </span>
  );
}
