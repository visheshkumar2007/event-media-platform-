import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Syne } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const syne = Syne({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-syne",
});

export const metadata: Metadata = {
  title: "ClubLens — Campus Event & Media Archive",
  description:
    "Centralized photography, video albums, AI tagging, and selfie discovery for clubs and societies.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={syne.variable}>
      <body className={`${jakarta.className} bg-[#0C0B0A] text-[#F4EFE6] antialiased`}>
        {children}
      </body>
    </html>
  );
}