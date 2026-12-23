import type { MetadataRoute } from "next";

// Icons are built from assets/brand/ by `pnpm icons`.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Fitness+ Tracker",
    // Home-screen label; same as appleWebApp.title in app/layout.tsx.
    short_name: "Tracker",
    description: "Personal tracker for Apple Fitness+ workouts: done list, notes, ratings and gaps.",
    start_url: "/workouts",
    display: "standalone",
    // The light --background (app/globals.css).
    background_color: "#f5f2ec",
    theme_color: "#f5f2ec",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
