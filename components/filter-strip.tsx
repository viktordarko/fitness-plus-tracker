"use client";

import { ChevronDownIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ModalityIcon } from "@/components/modality-icon";
import { modalityStyle } from "@/lib/modality";
import { cn } from "@/lib/utils";

/**
 * Put it in a next/form <Form> with a path action: each select submits as soon as it changes.
 * `weights` (one per select) share out the width by the longest value each can show.
 */
export function FilterStrip({
  weights = [1, 1, 1],
  className,
  children,
}: {
  weights?: readonly number[];
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-slot="filter-strip"
      style={{ gridTemplateColumns: `${weights.map((w) => `minmax(0,${w}fr)`).join(" ")} auto` }}
      className={cn("grid h-12 overflow-hidden rounded-lg border border-field bg-card", className)}
    >
      {children}
    </div>
  );
}

export interface FilterStripOption {
  value: string;
  /** Text in the native picker. */
  label: string;
  /** Shorter text for the cell; defaults to `label`. */
  short?: string;
  /** Its icon shows only in cells with room for it beside the longest modality name. */
  modalitySlug?: string | null;
}

/** Keyboard changes wait: arrow keys and type-ahead step a closed select one option at a time (Windows, Linux). */
const KEYBOARD_APPLY_MS = 600;

/**
 * The visible text mirrors an invisible native <select> on top, whose 16px text keeps iOS from zooming.
 * Don't give it a `key`: staying mounted keeps keyboard focus on it across navigations.
 * An `aria-label` must contain the visible label (WCAG 2.5.3).
 */
export function FilterStripSelect({
  label,
  name,
  defaultValue,
  options,
  "aria-label": ariaLabel,
}: {
  label: string;
  name: string;
  defaultValue: string;
  options: FilterStripOption[];
  "aria-label"?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  // A navigation that brings another value replaces whatever was picked here.
  const [fromUrl, setFromUrl] = useState(defaultValue);
  if (fromUrl !== defaultValue) {
    setFromUrl(defaultValue);
    setValue(defaultValue);
  }
  const keyboard = useRef(false);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chosen = options.find((o) => o.value === value) ?? options[0];

  const apply = (form: HTMLFormElement | null) => {
    clearTimeout(pending.current);
    pending.current = undefined;
    form?.requestSubmit();
  };

  return (
    <div
      data-slot="filter-strip-cell"
      className="@container relative flex min-w-0 flex-col justify-center border-l px-2 transition-colors first:border-l-0 hover:bg-accent has-[select:focus-visible]:bg-accent has-[select:focus-visible]:focus-outline-inset sm:px-2.5"
    >
      <span aria-hidden className="truncate text-[0.71875rem] leading-[1.2] font-medium text-muted-foreground">
        {label}
      </span>
      <span
        aria-hidden
        className="flex min-w-0 items-center justify-between gap-1 text-[0.90625rem] leading-tight font-semibold"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {chosen?.modalitySlug && (
            <ModalityIcon
              slug={chosen.modalitySlug}
              style={modalityStyle(chosen.modalitySlug)}
              className="text-(--mod) max-sm:hidden @max-[10.625rem]:hidden"
            />
          )}
          <span className="truncate">{chosen ? (chosen.short ?? chosen.label) : null}</span>
        </span>
        <ChevronDownIcon className="size-3.75 shrink-0 text-muted-foreground max-sm:hidden" strokeWidth={1.75} />
      </span>
      <select
        name={name}
        value={value}
        aria-label={ariaLabel ?? label}
        onPointerDown={() => {
          keyboard.current = false;
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && pending.current !== undefined) {
            event.preventDefault();
            apply(event.currentTarget.form);
            return;
          }
          keyboard.current = true;
        }}
        onChange={(event) => {
          setValue(event.target.value);
          const form = event.currentTarget.form;
          if (keyboard.current) {
            clearTimeout(pending.current);
            pending.current = setTimeout(() => apply(form), KEYBOARD_APPLY_MS);
          } else {
            apply(form);
          }
        }}
        onBlur={(event) => {
          if (pending.current !== undefined) apply(event.currentTarget.form);
        }}
        className="absolute inset-0 size-full cursor-pointer appearance-none text-base opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * For keyboard and no-JS use: out of sight until it has keyboard focus or scripting is off.
 * Not focus-ring: an ink outline would vanish on the ink fill.
 */
export function FilterStripSubmit({ children }: { children: string }) {
  return (
    <button
      type="submit"
      className={cn(
        "grid w-px cursor-pointer place-items-center overflow-hidden text-sm font-semibold whitespace-nowrap text-transparent outline-hidden active:translate-y-px",
        "focus-visible:w-auto focus-visible:bg-primary focus-visible:px-3.5 focus-visible:text-primary-foreground focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary-foreground focus-visible:outline-solid",
        "noscript:w-auto noscript:bg-primary noscript:px-3.5 noscript:text-primary-foreground noscript:hover:bg-primary/85",
      )}
    >
      {children}
    </button>
  );
}
