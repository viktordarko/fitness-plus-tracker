import type { Metadata } from "next";
import { BackLink } from "@/components/back-link";
import { SectionHeading } from "@/components/section-heading";
import { textLink } from "@/components/text-link";
import { SEATABLE_SOURCES } from "@/lib/sync/config";

export const metadata: Metadata = { title: "About" };

export default function AboutPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(2.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-10">
      <div className="flex flex-col gap-4">
        <BackLink href="/" className="mb-1.5">
          Back
        </BackLink>
        <h1 className="font-display text-[2.125rem] leading-none">About</h1>
        <p className="text-base leading-[1.55] text-pretty">
          A personal tracker for Apple Fitness+: mark what you&apos;ve done, keep private notes, rate workouts and see
          which episodes or release weeks you&apos;re missing. Without an account, all of that stays in your browser.
        </p>
      </div>
      <section className="flex flex-col gap-3">
        <SectionHeading title="Where the catalog comes from" />
        <p className="text-base leading-[1.55] text-pretty">
          The workout catalog is built from the community-maintained Fitness+ databases shared on Reddit, kept up to
          date by their maintainer by hand every week. Thank you for that work. This app syncs from them at most once a
          week (plus manual refreshes), cleans the data up, and never republishes the exports.
        </p>
        <ul className="flex flex-col divide-y border-y text-[0.90625rem]">
          {Object.values(SEATABLE_SOURCES).map((s) => (
            <li key={s.token} className="flex items-baseline justify-between gap-3 py-2.5">
              <a className={textLink} href={s.url} target="_blank" rel="noreferrer">
                {s.label}
              </a>
              <span className="text-[0.8125rem] text-muted-foreground">SeaTable</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3">
        <SectionHeading title="Not affiliated with Apple" />
        <p className="text-base leading-[1.55] text-pretty">
          Apple, Apple Fitness+ and Apple Health are trademarks of Apple Inc. This is an independent, non-commercial
          project. Workout links open Apple&apos;s own pages.
        </p>
      </section>
    </main>
  );
}
