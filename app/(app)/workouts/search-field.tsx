"use client";

import { SearchIcon } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";

/** Don't give it a `key`: it must stay mounted across navigations to keep keyboard focus after a search. */
export function SearchField({ q }: { q: string }) {
  const [value, setValue] = useState(q);
  // When a navigation changes q, it replaces the typed text.
  const [fromUrl, setFromUrl] = useState(q);
  if (fromUrl !== q) {
    setFromUrl(q);
    setValue(q);
  }

  return (
    <div className="relative">
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-muted-foreground"
        strokeWidth={1.75}
      />
      <Input
        name="q"
        type="search"
        aria-label="Search workouts"
        placeholder="Search title, trainer, moves…"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="pl-10 md:h-12"
      />
    </div>
  );
}
