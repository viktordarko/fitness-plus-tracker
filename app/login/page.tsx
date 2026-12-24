import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { textLink } from "@/components/text-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Wordmark } from "@/components/wordmark";
import { safeNext } from "@/lib/safe-next";
import { cn } from "@/lib/utils";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <LoginForm next={safeNext(typeof next === "string" ? next : null)} />;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]">
      <Wordmark href="/" className="self-start" />
      <Card className="gap-5 [--card-spacing:--spacing(5)]">
        <CardHeader>
          <CardTitle as="h1" className="text-[2.125rem] leading-none">
            Sign in
          </CardTitle>
          <CardDescription>We&apos;ll email you a 6-digit code. Access is by invitation.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<Skeleton className="h-36 w-full" />}>
            <Form searchParams={searchParams} />
          </Suspense>
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        No account?{" "}
        <Link href="/workouts" className={cn(textLink, "max-sm:tap-target")}>
          Look around without one
        </Link>
      </p>
    </main>
  );
}
