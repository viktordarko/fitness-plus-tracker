"use client";

import { useEffect } from "react";
import { timeZoneCookie } from "@/lib/time-zone";

/** Tells the server the reader's time zone, so "this month" on Stats follows their calendar. */
export function TimeZoneCookie() {
  useEffect(() => {
    const cookie = timeZoneCookie(Intl.DateTimeFormat().resolvedOptions().timeZone, document.cookie);
    if (cookie) document.cookie = cookie;
  }, []);
  return null;
}
