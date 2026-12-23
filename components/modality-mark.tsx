import type { ReactNode } from "react";
import { ModalityIcon } from "@/components/modality-icon";
import { modalityStyle } from "@/lib/modality";
import { cn } from "@/lib/utils";

/**
 * Use it in a flex row. In running text it rides high, because an inline-flex box takes its baseline from the icon:
 * use ModalityIcon with a vertical-align there.
 */
export function ModalityMark({
  slug,
  name,
  children,
  className,
}: {
  slug: string | null | undefined;
  name: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span
      data-slot="modality-mark"
      className={cn("inline-flex min-w-0 items-center gap-1.5", className)}
      style={modalityStyle(slug)}
    >
      <ModalityIcon slug={slug} className="size-[1.15em] text-(--mod)" />
      <span className="min-w-0 truncate" title={children ? name : undefined}>
        {children ?? name}
      </span>
    </span>
  );
}
