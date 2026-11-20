import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Together — Shared life, less spending",
  description: "A simple place to organize shared homes, shopping, and expenses."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
