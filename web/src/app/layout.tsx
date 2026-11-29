import type { Metadata } from "next";
import "@fontsource-variable/public-sans";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";

export const metadata: Metadata = {
  title: "PathFinder · find classes that count",
  description:
    "Search Notre Dame classes by several requirements at once, filter by days and times, and plan your semester. A student-built tool.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
