import { ButtonLink } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-7 pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]">
      <div className="flex flex-col gap-3 pt-4 rule-top">
        <h1>
          <Wordmark size="lg" />
        </h1>
        <p className="text-base leading-[1.55] text-pretty text-muted-foreground">
          Every Apple Fitness+ workout in one list: what you&apos;ve done, what you&apos;re missing, your notes and
          ratings.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <ButtonLink href="/workouts" size="lg" className="flex-1 sm:flex-none">
          Open workouts
        </ButtonLink>
        <ButtonLink href="/about" size="lg" variant="outline">
          About
        </ButtonLink>
      </div>
    </main>
  );
}
