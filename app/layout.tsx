import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import "@/lib/brand/tokens.css";
import { appBodyFont, appDisplayFont } from "@/lib/brand/app-fonts";
import { SHARE_IMAGE, SITE_ORIGIN } from "@/lib/marketing/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: "Taylslate",
  description:
    "Tell us the product and who buys it. We interpret the brief, build a test portfolio, write the insertion order, and pay the show when the read runs.",
  openGraph: {
    images: [SHARE_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    images: [SHARE_IMAGE],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${appDisplayFont.variable} ${appBodyFont.variable}`}
    >
      <body>
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}