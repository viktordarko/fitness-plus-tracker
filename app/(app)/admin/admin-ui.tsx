import { CircleAlertIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { BackLink } from "@/components/back-link";
import { PageTitle } from "@/components/page-title";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

// Imported by server and client components: keep data access and actions out.

/** Bleeds 8px on each side so the inset focus outline doesn't cross the row's content. */
export const rowLink = "-mx-2 rounded-lg px-2 transition-colors hover:bg-accent/60 focus-ring-inset";

/** The focus outline is inset because the Badge around the button clips its overflow. */
export const chipRemoveButton =
  "grid size-5 place-items-center rounded-xs text-muted-foreground transition-colors hover:bg-foreground/8 hover:text-foreground focus-ring-inset disabled:opacity-50";

export const inlineCode = "rounded-[3px] bg-muted px-1 py-px font-mono text-[0.9em] text-foreground";

export const ledgerList = "flex flex-col rule-top divide-y border-b";

export { rowTitle } from "@/components/ledger";
export const rowMeta = "text-[0.8125rem] leading-snug text-muted-foreground tabular-nums";

/** "needs_review" -> "Needs review". */
export function sentenceCase(value: string): string {
  const text = value.replaceAll("_", " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const SYNC_TRIGGER_LABEL = { cron: "Scheduled", cli: "CLI" };

export function syncTriggerLabel(trigger: string): string {
  return Object.hasOwn(SYNC_TRIGGER_LABEL, trigger)
    ? SYNC_TRIGGER_LABEL[trigger as keyof typeof SYNC_TRIGGER_LABEL]
    : sentenceCase(trigger);
}

export function AdminHeader({
  back,
  title,
  action,
  lede,
}: {
  back?: { href: string; label: string };
  title: ReactNode;
  action?: ReactNode;
  lede?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      {back && (
        <BackLink href={back.href} className="mb-2.5">
          {back.label}
        </BackLink>
      )}
      {action ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <PageTitle>{title}</PageTitle>
          {action}
        </div>
      ) : (
        <PageTitle>{title}</PageTitle>
      )}
      {lede && <p className="max-w-[40em] text-sm leading-normal text-pretty text-muted-foreground">{lede}</p>}
    </div>
  );
}

export function Notice({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-lg border border-destructive/45 px-3 py-2.5 text-[0.84375rem] leading-snug",
        className,
      )}
      {...props}
    >
      <CircleAlertIcon aria-hidden className="mt-px size-4 shrink-0 text-destructive" strokeWidth={2} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function ErrorText({ className, children, ...props }: ComponentProps<"p">) {
  return (
    <p className={cn("flex items-start gap-1.5 text-[0.78125rem] leading-snug text-destructive", className)} {...props}>
      <CircleAlertIcon aria-hidden className="mt-px size-3.5 shrink-0" strokeWidth={2} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** For any number of `StatFigure dl size="md"` cells; StatLedger's "tiles" layout is for exactly four. */
export function CountLedger({ className, children, ...props }: ComponentProps<"dl">) {
  return (
    <dl
      data-slot="count-ledger"
      className={cn(
        "grid border-b rule-top",
        "max-sm:grid-cols-3 max-sm:*:not-nth-[3n+1]:border-l max-sm:*:not-nth-[3n+1]:pl-3 max-sm:*:nth-[n+4]:border-t",
        "sm:grid-cols-4 sm:*:not-nth-[4n+1]:border-l sm:*:not-nth-[4n+1]:pl-4 sm:*:nth-[n+5]:border-t",
        className,
      )}
      {...props}
    >
      {children}
    </dl>
  );
}

export function Count({ value }: { value: number }) {
  return <span className={value === 0 ? "text-muted-foreground" : undefined}>{value.toLocaleString()}</span>;
}

const SYNC_STATUS_VARIANT: Record<string, "secondary" | "destructive" | "outline"> = {
  succeeded: "outline",
  previewed: "secondary",
  running: "outline",
  needs_review: "destructive",
  failed: "destructive",
};

export function SyncStatusBadge({ status }: { status: string }) {
  const variant = SYNC_STATUS_VARIANT[status] ?? "outline";
  return (
    <Badge variant={variant}>
      {variant === "destructive" && <CircleAlertIcon aria-hidden data-icon="inline-start" />}
      {sentenceCase(status)}
    </Badge>
  );
}

export function ListSkeleton({ rows = 6, filters = false }: { rows?: number; filters?: boolean }) {
  return (
    <div aria-hidden className="flex flex-col gap-4">
      {filters && <Skeleton className="h-11 w-full rounded-lg" />}
      <div className="flex flex-col divide-y rule-top">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 py-3.5">
            <Skeleton className="h-4 w-3/5 max-w-80" />
            <Skeleton className="h-3 w-2/5 max-w-52" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      <div className="pt-2.5 rule-top">
        <Skeleton className="h-6 w-28" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className={cn("flex flex-col gap-2", i === 0 && "sm:col-span-2")}>
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-11 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}
