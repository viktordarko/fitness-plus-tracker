import Link from "next/link";
import { ModalityMark } from "@/components/modality-mark";
import { inlineFocus } from "@/components/text-link";
import { formatCount, percent } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface MeterRow {
  name: string;
  done: number;
  total: number;
  href?: string;
  /** Only for modality groupings: undefined shows no icon, null the fallback one. */
  modalitySlug?: string | null;
}

export function MeterList({ rows, label, className }: { rows: MeterRow[]; label: string; className?: string }) {
  return (
    <ul aria-label={label} className={cn("flex flex-col", className)}>
      {rows.map((r) => {
        const share = r.total ? Math.min(1, r.done / r.total) : 0;
        const name = r.href ? (
          <Link href={r.href} className={cn("underline-offset-3 hover:underline", inlineFocus)}>
            {r.name}
          </Link>
        ) : (
          r.name
        );
        return (
          <li
            key={r.name}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 pt-1.75 pb-2.25 sm:grid-cols-[11rem_minmax(0,1fr)_9.5rem] sm:gap-x-5"
          >
            <span className="flex min-w-0 items-center text-[0.90625rem] font-medium whitespace-nowrap">
              {r.modalitySlug !== undefined ? (
                <ModalityMark slug={r.modalitySlug} name={r.name}>
                  {r.href ? name : undefined}
                </ModalityMark>
              ) : (
                <span className="truncate" title={r.name}>
                  {name}
                </span>
              )}
            </span>
            <div
              role="meter"
              aria-label={r.name}
              aria-valuemin={0}
              aria-valuemax={r.total}
              aria-valuenow={r.done}
              aria-valuetext={`${r.done} of ${r.total} done`}
              className="col-span-2 row-start-2 h-1.25 overflow-hidden rounded-[3px] bg-viz-track sm:col-span-1 sm:col-start-2 sm:row-start-1"
            >
              <div
                className={cn("h-full rounded-r-[3px] bg-viz-fill", r.done > 0 && "min-w-0.5")}
                style={{ width: `${share * 100}%` }}
              />
            </div>
            <span className="flex items-baseline justify-end gap-2.5 text-[0.8125rem] text-muted-foreground tabular-nums sm:col-start-3 sm:row-start-1">
              <span>
                {formatCount(r.done)} / {formatCount(r.total)}
              </span>
              <b className="min-w-7.5 text-right font-semibold text-foreground">{percent(r.done, r.total)}</b>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
