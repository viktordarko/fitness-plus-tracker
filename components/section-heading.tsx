import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

type HeadingTag = "h1" | "h2" | "h3";

export interface SectionHeadingProps {
  title: ReactNode;
  meta?: ReactNode;
  as?: HeadingTag;
  id?: string;
  className?: string;
}

export function SectionHeading({ title, meta, as: Heading = "h2", id, className }: SectionHeadingProps) {
  return (
    <div
      data-slot="section-heading"
      className={cn("flex items-baseline justify-between gap-3 pt-2.5 rule-top", className)}
    >
      <Heading id={id} className="font-display text-[1.4375rem] leading-[1.1]">
        {title}
      </Heading>
      {meta !== undefined && meta !== null && (
        <span className="shrink-0 text-[0.8125rem] text-muted-foreground tabular-nums">{meta}</span>
      )}
    </div>
  );
}

/** Pass `id` to label the section by its heading. */
export function Section({
  title,
  meta,
  as,
  id,
  className,
  children,
  ...props
}: Omit<SectionHeadingProps, "className"> & Omit<ComponentProps<"section">, "title">) {
  return (
    <section aria-labelledby={id} className={cn("flex flex-col gap-3", className)} {...props}>
      <SectionHeading title={title} meta={meta} as={as} id={id} />
      {children}
    </section>
  );
}
