import { cn } from "cn";
import * as React from "react";

/** Browsers without field-sizing can't grow it with its content, so only they keep the resize grip. */
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "field-sizing-content min-h-[100px] w-full min-w-0 resize-y rounded-lg border border-field bg-card px-3 py-2.5 text-base leading-normal text-foreground focus-ring transition-[color,border-color,box-shadow] placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [@supports(field-sizing:content)]:resize-none",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
