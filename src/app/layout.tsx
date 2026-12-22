import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { RequiredMarks } from "@/components/required-marks";

// Downloaded at build time and served from this app, so visitors never call Google.
const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = { title: "Ryt2Buy.com" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} antialiased`}>
      <body>{children}<RequiredMarks /></body>
    </html>
  );
}
