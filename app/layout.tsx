import type { Metadata } from "next";
import AppShell from "./components/AppShell";
import "./globals.css";

export const metadata: Metadata = {
  title: "FileWorkspace",
  description: "A private, browser-based workspace for editing, merging and converting documents",
  icons: {
    icon: [
      { url: "/branding/favicon-light.png", type: "image/png", sizes: "64x64", media: "(prefers-color-scheme: light)" },
      { url: "/branding/favicon-dark.png", type: "image/png", sizes: "64x64", media: "(prefers-color-scheme: dark)" }
    ],
    apple: [{ url: "/branding/apple-touch-light.png", sizes: "180x180", type: "image/png" }]
  }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="light" data-scroll-behavior="smooth">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
