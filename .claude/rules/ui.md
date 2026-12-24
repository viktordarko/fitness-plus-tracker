---
paths:
  - "app/**/*.tsx"
  - "app/**/*.css"
  - "components/**/*.{ts,tsx}"
  - "assets/**"
---

# UI and design system ("Training log")

- Tokens (colours, radii, fonts, viz palette, modality colours) are defined only in `app/globals.css`: `:root`, where
  a colour is `light-dark(<light>, <dark>)`, and `@theme inline`. Components use the semantic utilities (`bg-background`,
  `text-muted-foreground`, `border-field`, `bg-signal`, `bg-viz-seq-2`, ...). No hex, rgb or oklch literals and
  no arbitrary colour values in components. A new token goes in both places.
- Read the "Type and ledger utilities" comment in `app/globals.css` before adding styles: `font-display`,
  `rule-top`, `meta-dots`, `sticky-under-header`, `focus-ring`, `focus-ring-inset`, `focus-outline`,
  `focus-outline-inset`, `tap-target`, `forced-on`, `page-gutter-x`, `page-bleed-x`, `sticky-save-bar`. Reuse
  them instead of rebuilding them from raw utilities.
- Font sizes are in rem (`text-sm`, `text-[0.8125rem]`), never px, so text follows the reader's browser font size. So
  are the boxes sized around text. Only the release calendar's axis labels are px: they sit in fixed cells.
- Focus is always `focus-ring` or `focus-ring-inset` (ink outline). Never `ring-*` halos, never the signal orange.
- Dark mode follows `prefers-color-scheme` only: no `.dark` class, no theme toggle.
- `cn` (the `cn` package, a drop-in for clsx + tailwind-merge) drops a `leading-*` that comes before a `text-*`
  size, in the same string or an earlier argument. Write the size first, then the line-height. When a
  component's base classes set `leading-*` and the caller passes a `text-*` size through `className`, the caller
  passes the `leading-*` too (see `components/ui/label.tsx`, `components/ledger.ts`).
- `components/ui/` is shadcn (style `base-nova`) on Base UI (`@base-ui/react`), not Radix: compose with the
  `render` prop, not `asChild`. To navigate, use `ButtonLink`, not a `Button` that renders a link.
- Icons: `lucide-react`, 16px (15 at `sm`), only where they carry meaning. Modality (activity) icons are the
  app's own drawings: `ModalityIcon` in `components/modality-icon.tsx`. A new drawing follows the rules in that
  file's header comment, which `tests/unit/modality-icon.test.ts` checks.
- Modality colour: `style={modalityStyle(slug)}` from `lib/modality.ts`, then paint bands with `bg-(--mod)` and
  icons with `text-(--mod)` (see `components/modality-mark.tsx`).
- The favicon and app icons come from `assets/brand/*.svg` through `pnpm icons`; don't edit `app/icon.svg`,
  `app/favicon.ico`, `app/apple-icon.png` or `public/icons/*` by hand.
- Server Components by default; add `"use client"` only for interactivity. The React Compiler memoizes, so
  no `useMemo`/`useCallback`/`memo` for performance.
- Touch targets: at least 44x44 on phones (`tap-target`, or `max-sm:h-11` on small buttons).
