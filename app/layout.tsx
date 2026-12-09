import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PM Panel",
  description: "Observability, evaluation and cost for your AI chatbot.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
