"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/*
 * The layout stays mounted across navigation. After a sign-out in another tab, or an expired session, its header would
 * still look signed in while the pages save to this browser. So each page compares its viewer with the layout's.
 */
let layoutViewer: string | null | undefined;

/** `id` is null for visitors. */
export function LayoutViewer({ id }: { id: string | null }) {
  useEffect(() => {
    layoutViewer = id;
  }, [id]);
  return null;
}

export function PageViewer({ id }: { id: string | null }) {
  const router = useRouter();
  useEffect(() => {
    if (layoutViewer !== undefined && layoutViewer !== id) router.refresh();
  }, [id, router]);
  return null;
}
