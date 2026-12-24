"use client";

import { CheckIcon, CircleXIcon, InfoIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

/** The rest of the toast styles are in the sonner block of app/globals.css. */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="system"
      className="toaster group"
      icons={{
        success: (
          <span className="grid size-4.5 place-items-center rounded-full bg-signal text-signal-foreground">
            <CheckIcon className="size-2.75" strokeWidth={3.5} />
          </span>
        ),
        info: <InfoIcon className="size-4.5 text-muted-foreground" />,
        warning: <TriangleAlertIcon className="size-4.5 text-foreground" />,
        error: <CircleXIcon className="size-4.5 text-destructive" />,
        loading: <Loader2Icon className="size-4.5 animate-spin text-muted-foreground" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
