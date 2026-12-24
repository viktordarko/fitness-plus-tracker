import Link from "next/link";
import { cn } from "@/lib/utils";

/** The real space between the two words makes the accessible name "Fitness+ Tracker". */
export function Wordmark({
  href,
  size = "default",
  className,
}: {
  href?: string;
  size?: "default" | "lg";
  className?: string;
}) {
  const lg = size === "lg";
  // cn drops a leading-* that comes before a text-* size.
  const classes = cn(
    "inline-block whitespace-nowrap",
    lg ? "text-base" : "text-[0.8125rem]",
    "leading-none",
    className,
  );
  const content = (
    <>
      <span
        className={cn(
          "font-display tracking-[0.005em] text-foreground",
          lg ? "text-[2.75rem]" : "text-[1.3125rem] sm:text-[1.4375rem]",
        )}
      >
        Fitness+
      </span>{" "}
      {/* The app header has no room for it on small tablets, nor on phones set to large text (rem follows that size). */}
      <span className="ml-px font-medium text-muted-foreground in-[header]:max-[20.875rem]:sr-only in-[header]:sm:max-md:sr-only">
        Tracker
      </span>
    </>
  );
  return href ? (
    <Link href={href} className={cn(classes, "rounded-sm focus-ring max-sm:tap-target")}>
      {content}
    </Link>
  ) : (
    <span className={classes}>{content}</span>
  );
}
