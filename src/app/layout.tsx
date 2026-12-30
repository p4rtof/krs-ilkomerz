import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "KRS ILKOMERZ",
  description: "for ilkomerz, created by aaron",
  authors: [{ name: "aaron" }],
  openGraph: {
    title: "KRS ILKOMERZ",
    description: "for ilkomerz, created by aaron",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "KRS ILKOMERZ",
    description: "for ilkomerz, created by aaron",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${inter.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-slate-50">{children}</body>
    </html>
  );
}