import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Liquidation Intelligence | Risk Terminal",
  description:
    "Historical liquidation risk research for Hyperliquid perpetual markets.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
