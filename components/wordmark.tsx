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
  const classes = cn("inline-block whitespace-nowrap", lg ? "text-base" : "text-[13px]", "leading-none", className);
  const content = (
    <>
      <span
        className={cn(
          "font-display tracking-[0.005em] text-foreground",
          lg ? "text-[44px]" : "text-[21px] sm:text-[23px]",
        )}
      >
        Fitness+
      </span>{" "}
      <span className="ml-px font-medium text-muted-foreground">Tracker</span>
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
