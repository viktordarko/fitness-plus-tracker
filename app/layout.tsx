import type { Metadata, Viewport } from "next";
import { Archivo, Instrument_Sans } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
const instrumentSans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument-sans", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Fitness+ Tracker", template: "%s · Fitness+ Tracker" },
  description: "Personal tracker for Apple Fitness+ workouts: done list, notes, ratings and gaps.",
  applicationName: "Fitness+ Tracker",
  // Home-screen label; same as short_name in app/manifest.ts.
  appleWebApp: { capable: true, title: "Tracker", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Also in app/globals.css: this one lets the browser paint a dark page before the stylesheet arrives.
  colorScheme: "light dark",
  // --background in each scheme (app/globals.css).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f2ec" },
    { media: "(prefers-color-scheme: dark)", color: "#110f0d" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} ${instrumentSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {children}
        {/* At the top so toasts never cover the sticky bottom bars. */}
        <Toaster
          position="top-center"
          offset={{ top: "calc(env(safe-area-inset-top) + var(--app-header-h) + 0.5rem)" }}
          mobileOffset={{ top: "calc(env(safe-area-inset-top) + var(--app-header-h) + 0.5rem)" }}
        />
      </body>
    </html>
  );
}
