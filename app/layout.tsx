import type { Metadata } from "next";
import { DM_Sans, IBM_Plex_Sans_Arabic, Geist_Mono } from "next/font/google";
import "./globals.css";

// Latin: DM Sans. Arabic: IBM Plex Sans Arabic (DM Sans has no Arabic glyphs, so the stack falls through to it).
// adjustFontFallback off: its generated fallback face is Arial, which has Arabic glyphs and would win over Plex.
// next/font downloads the fonts at build time and serves them from the app, so the panel works offline afterwards.
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin", "latin-ext"], adjustFontFallback: false });
const plexArabic = IBM_Plex_Sans_Arabic({ variable: "--font-plex-arabic", subsets: ["arabic"], weight: ["400", "500", "600"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "PM Panel",
  description: "Observability, evaluation and cost for your AI chatbot.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`phx font-phx min-h-screen bg-phx-bg text-phx-fg text-sm antialiased ${dmSans.variable} ${plexArabic.variable} ${geistMono.variable}`}>{children}</body>
    </html>
  );
}
