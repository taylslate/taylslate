import { ImageResponse } from "next/og";
import { LAUNCH } from "@/lib/marketing/launch-copy";
import { inkGoldHex } from "@/lib/brand/tokens";

export const alt = "Taylslate. Make 2027 the year you win with podcast ads.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Fraunces and Figtree are not files in this repo, and next/font does not
// ship them (it downloads woff2 at build time). ImageResponse here keeps
// the bundled sans so the card does not fetch a font on each request.
// The mark is public/mark.png, not an SVG, so the wordmark stays text.

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: inkGoldHex.navy,
          color: inkGoldHex.cream,
          padding: "72px",
        }}
      >
        <div style={{ display: "flex", fontSize: 28, fontWeight: 600 }}>
          taylslate
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              display: "flex",
              fontSize: 22,
              letterSpacing: 3,
              color: inkGoldHex.goldOnNavy,
              textTransform: "uppercase",
            }}
          >
            {LAUNCH.eyebrow}
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 64,
              fontWeight: 600,
              lineHeight: 1.05,
              marginTop: 20,
              maxWidth: 980,
            }}
          >
            {LAUNCH.headline}
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
