import { cn } from "cn";
import * as React from "react";

/** Only for a lone surface such as sign-in. Sections inside pages are ruled, not boxed: use Section. */
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "group/card flex flex-col gap-(--card-spacing) rounded-lg border bg-card py-(--card-spacing) text-sm text-card-foreground [--card-spacing:--spacing(4)]",
        className,
      )}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn("grid auto-rows-min items-start gap-1.5 px-(--card-spacing)", className)}
      {...props}
    />
  );
}

function CardTitle({
  className,
  as: Title = "div",
  ...props
}: React.ComponentProps<"div"> & { as?: "div" | "h1" | "h2" | "h3" }) {
  return (
    <Title data-slot="card-title" className={cn("font-display text-[1.4375rem] leading-[1.1]", className)} {...props} />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-[0.84375rem] leading-snug text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("px-(--card-spacing)", className)} {...props} />;
}

export { Card, CardHeader, CardTitle, CardDescription, CardContent };
