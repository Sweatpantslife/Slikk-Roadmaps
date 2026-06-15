import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { KeyboardShortcuts } from "@/components/KeyboardShortcuts";
import { SITE } from "@/lib/config";
import { getActiveProject } from "@/lib/project";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const project = await getActiveProject();
  const name = project ? `${project.name} · ${SITE.name}` : SITE.title;
  return {
    title: {
      default: name,
      template: `%s · ${name}`,
    },
    description: project
      ? project.tagline ?? `Share feedback, follow the roadmap, and see what's new in ${project.name}.`
      : `${SITE.heroTitle} Share feedback, follow the roadmap, and see what's shipping across ${SITE.name}.`,
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-screen flex-col">
        <Header />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">{children}</main>
        <Footer />
        <KeyboardShortcuts />
      </body>
    </html>
  );
}
