import type { MetadataRoute } from "next";
import { inkGoldHex } from "@/lib/brand/tokens";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Taylslate",
    short_name: "Taylslate",
    description:
      "Find shows worth testing, score the fit, build the media plan, and pay the host when the read runs.",
    start_url: "/",
    display: "standalone",
    background_color: inkGoldHex.canvas,
    theme_color: inkGoldHex.navy,
    icons: [
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
      {
        src: "/mark.png",
        sizes: "500x500",
        type: "image/png",
      },
    ],
  };
}
