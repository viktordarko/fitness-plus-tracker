"use client";

import { EyeOffIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { hideModalities } from "@/app/(app)/workouts/actions";
import { ModalityIcon } from "@/components/modality-icon";
import { textLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { attempt } from "@/lib/attempt";
import { modalityStyle } from "@/lib/modality";
import { cn } from "@/lib/utils";
import { forgetListsAfter } from "@/lib/workout-lists";

/** Opens the choice of modalities to keep out of Workouts and Stats. */
export function HideModalities({
  modalities,
  hidden,
  signedIn,
  showAllHref,
  hideAgainHref,
  className,
}: {
  modalities: Array<{ slug: string; name: string }>;
  /** The saved choice. */
  hidden: string[];
  signedIn: boolean;
  /** The same page with the hidden ones back in it. */
  showAllHref?: string;
  /** Set while they are back: the same page without them. */
  hideAgainHref?: string;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(hidden);
  const [saving, setSaving] = useState(false);
  const count = hideAgainHref ? 0 : hidden.length;

  async function save() {
    const changed = chosen.length !== hidden.length || chosen.some((slug) => !hidden.includes(slug));
    if (changed) {
      setSaving(true);
      const result = await attempt(() => hideModalities({ modalities: chosen, signedIn }));
      forgetListsAfter(result);
      setSaving(false);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
    }
    setOpen(false);
    if (hideAgainHref) router.replace(hideAgainHref, { scroll: false });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setChosen(hidden);
      }}
    >
      <DialogTrigger render={<Button size="sm" variant="outline" className={cn("max-sm:h-11", className)} />}>
        <EyeOffIcon data-icon="inline-start" strokeWidth={1.75} />
        <span>
          {count > 0 ? `${count} hidden` : "Hide"}
          <span className={count > 0 ? "sr-only" : "max-sm:sr-only"}> modalities</span>
        </span>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Hide modalities</DialogTitle>
        <DialogDescription className="mt-1.5">
          Pick the ones you don&apos;t want in Workouts and Stats. Choosing one under Modality still shows it.
        </DialogDescription>
        <div role="group" aria-label="Hidden modalities" className="mt-3.5 flex flex-wrap gap-1.5">
          {modalities.map(({ slug, name }) => {
            const pressed = chosen.includes(slug);
            return (
              <button
                key={slug}
                type="button"
                aria-pressed={pressed}
                onClick={() => setChosen(pressed ? chosen.filter((s) => s !== slug) : [...chosen, slug])}
                style={modalityStyle(slug)}
                className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-input bg-card px-2.5 text-sm font-medium focus-ring transition-colors select-none hover:not-aria-pressed:bg-accent aria-pressed:forced-on aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:h-9"
              >
                {pressed ? (
                  <EyeOffIcon aria-hidden className="size-4" strokeWidth={1.75} />
                ) : (
                  <ModalityIcon slug={slug} className="size-4 text-(--mod)" />
                )}
                {name}
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
          {showAllHref && count > 0 && (
            <Link
              href={showAllHref}
              scroll={false}
              onClick={() => setOpen(false)}
              className={cn(textLink, "text-sm max-sm:tap-target")}
            >
              Show all for now
            </Link>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
