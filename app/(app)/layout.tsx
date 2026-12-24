import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { HeaderAdminLink, HeaderNav } from "@/components/header-nav";
import { MobileTabs } from "@/components/mobile-tabs";
import { headerLinkClass } from "@/components/nav-items";
import { TimeZoneCookie } from "@/components/time-zone-cookie";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LayoutViewer } from "@/components/viewer-sync";
import { Wordmark } from "@/components/wordmark";
import { countToCheck } from "@/lib/admin/gone-from-source";
import { getViewer, type Viewer } from "@/lib/auth";
import { signOut } from "../login/actions";

/** "unknown" when Auth can't be reached: the page shows the error screen, and throwing here would take the header too. */
async function layoutViewer(): Promise<Viewer | null | "unknown"> {
  try {
    return await getViewer();
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return "unknown";
  }
}

async function VisitorNotice() {
  const viewer = await layoutViewer();
  if (viewer) return <LayoutViewer id={viewer === "unknown" ? viewer : viewer.id} />;
  return (
    <>
      <LayoutViewer id={null} />
      <p className="rounded-lg border bg-card px-3 py-2 text-[0.84375rem] leading-snug text-muted-foreground">
        <b className="font-semibold text-foreground">You&apos;re not signed in.</b> What you tick, rate or write stays
        in this browser only, and is lost when its data is cleared.
      </p>
    </>
  );
}

/** Tells an admin, on every page, that workouts wait for a decision. A failed count must not take the header down. */
async function ToCheckBadge() {
  let count = 0;
  try {
    count = await countToCheck();
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
  }
  if (count === 0) return null;
  return (
    <Badge variant="destructive" className="h-5 px-1.5">
      {count}
      <span className="sr-only"> to check</span>
    </Badge>
  );
}

async function ViewerMenu() {
  const viewer = await layoutViewer();
  if (!viewer) {
    return (
      <ButtonLink href="/login" size="sm" variant="outline" className="max-sm:h-11">
        Sign in
      </ButtonLink>
    );
  }
  return (
    <div className="flex h-full items-center gap-0.5">
      {viewer !== "unknown" && viewer.role === "admin" && (
        <HeaderAdminLink
          badge={
            <Suspense>
              <ToCheckBadge />
            </Suspense>
          }
        />
      )}
      <form action={signOut}>
        <Button type="submit" size="sm" variant="ghost" className={headerLinkClass}>
          Sign out
        </Button>
      </form>
    </div>
  );
}

/*
 * Stacking: header and tab bar z-40, stuck week headers z-30, the header's hairline z-20. The hairline is a separate
 * element so a stuck week header can cover it with its own rule.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="sticky top-0 z-40 bg-background pt-[env(safe-area-inset-top)]">
        <nav className="mx-auto flex h-[calc(var(--app-header-h)-1px)] w-full max-w-5xl items-center gap-4 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(var(--page-gutter),env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))] lg:gap-9">
          <Wordmark href="/workouts" />
          <HeaderNav className="hidden sm:flex" />
          <div className="ml-auto flex h-full items-center">
            <Suspense fallback={<Skeleton className="h-7 w-20" />}>
              <ViewerMenu />
            </Suspense>
          </div>
        </nav>
      </header>
      <div aria-hidden className="sticky top-[calc(var(--app-header-h)-1px+env(safe-area-inset-top))] z-20 border-t" />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 pt-5 page-gutter-x pb-[calc(env(safe-area-inset-bottom)+var(--app-tabbar-h)+1.75rem)] sm:pt-8 sm:pb-12">
        <Suspense>
          <VisitorNotice />
        </Suspense>
        {children}
      </main>
      <MobileTabs />
      <TimeZoneCookie />
    </div>
  );
}
