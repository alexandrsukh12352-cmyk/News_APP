import type { Metadata, Viewport } from "next";
import { PwaRegister } from "@/components/pwa-register";
import "./globals.css";

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#171f28" },
  ],
};

export const metadata: Metadata = {
  title: "Сводка",
  description: "Новости выбранных изданий с переводом, склейкой и поиском источника.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Сводка",
    statusBarStyle: "default",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className="h-full antialiased">
      <body className="min-h-full">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
