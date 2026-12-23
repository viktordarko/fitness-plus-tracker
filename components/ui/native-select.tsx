import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import * as React from "react";

/** `className` goes on the wrapper, every other prop on the <select>. */
function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <div
      data-slot="native-select-wrapper"
      className={cn("group/native-select relative min-w-0 has-[select:disabled]:opacity-50", className)}
    >
      <select
        data-slot="native-select"
        className="h-11 w-full min-w-0 appearance-none truncate rounded-lg border border-field bg-card py-1 pr-9 pl-3 text-base text-foreground focus-ring transition-[color,border-color,box-shadow] disabled:pointer-events-none disabled:cursor-not-allowed aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20"
        {...props}
      />
      <ChevronDownIcon
        aria-hidden
        data-slot="native-select-icon"
        className="pointer-events-none absolute top-1/2 right-3 size-[15px] -translate-y-1/2 text-muted-foreground"
        strokeWidth={1.75}
      />
    </div>
  );
}

function NativeSelectOption(props: React.ComponentProps<"option">) {
  return <option data-slot="native-select-option" {...props} />;
}

function NativeSelectOptGroup(props: React.ComponentProps<"optgroup">) {
  return <optgroup data-slot="native-select-optgroup" {...props} />;
}

export { NativeSelect, NativeSelectOption, NativeSelectOptGroup };
