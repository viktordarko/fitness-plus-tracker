"use client";

import { ChevronLeftIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Whether the page before this one is `path`, whatever its filters. False without the Navigation API. */
function cameFrom(path: string): boolean {
  if (!("navigation" in window)) return false;
  const { currentEntry } = window.navigation;
  const before = currentEntry && window.navigation.entries()[currentEntry.index - 1];
  return Boolean(before?.url && new URL(before.url).pathname === path);
}

/**
 * Goes back when the reader came from that page, so its filters and place in the list stay. Leave 22px between it and
 * the page title.
 */
export function BackLink({ href, className, children, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onNavigate={(event) => {
        if (!cameFrom(href)) return;
        event.preventDefault();
        router.back();
      }}
      className={cn(
        "tap-target -mt-1.5 -ml-[5px] inline-flex items-center gap-0.5 self-start rounded-sm text-[14.5px] font-medium text-muted-foreground focus-ring transition-colors hover:text-foreground",
        className,
      )}
      {...props}
    >
      <ChevronLeftIcon aria-hidden className="size-[18px]" strokeWidth={2} />
      {children}
    </Link>
  );
}
