import { describe, expect, it } from "vitest";
import { isLikelyBrandChannel } from "./brand-channel";

describe("isLikelyBrandChannel", () => {
  it("filters product-brand storefronts", () => {
    expect(
      isLikelyBrandChannel({
        title: "Sun Home Saunas",
        description:
          "We offer high quality saunas direct to your door. The best customer service in the industry. When you buy a sauna from us, our products are backed by warranties.",
      })
    ).toEqual({ brand: true, reason: "our products" });

    expect(
      isLikelyBrandChannel({
        title: "BlueCube",
        description: "BlueCube builds luxury cold plunge tubs. Shop our collection. Free shipping in the US.",
      })
    ).toEqual({ brand: true, reason: "free shipping" });

    expect(
      isLikelyBrandChannel({
        title: "BlueCube Cold Plunge Tubs",
        description: "We design cold plunge tubs and sell them with a warranty.",
      })
    ).toEqual({ brand: true, reason: "storefront" });
  });

  it("filters the searching brand's own channel by name or domain", () => {
    expect(
      isLikelyBrandChannel({
        title: "Kettlebell Kings",
        description: "Training gear from our shop.",
        brandName: "Kettlebell Kings",
      })
    ).toEqual({ brand: true, reason: "searching brand" });

    expect(
      isLikelyBrandChannel({
        title: "Kettlebell Kings Official",
        description: "",
        brandName: "Kettlebell Kings",
      })
    ).toEqual({ brand: true, reason: "searching brand" });

    expect(
      isLikelyBrandChannel({
        title: "BlueCube",
        description: "Shop now at bluecubebaths.com",
        brandDomain: "https://www.bluecubebaths.com/collections/all",
      })
    ).toEqual({ brand: true, reason: "searching brand" });
  });

  it("filters a title that ends with a company marker", () => {
    expect(
      isLikelyBrandChannel({
        title: "Maker Co",
        description: "I'm a host. Shop my favorites.",
      })
    ).toEqual({ brand: true, reason: "Co" });
    expect(
      isLikelyBrandChannel({ title: "Acme, Inc.", description: "the channel for your training" })
    ).toEqual({ brand: true, reason: "Inc" });
    expect(isLikelyBrandChannel({ title: "Gear Store", description: "podcast about tools" })).toEqual({
      brand: true,
      reason: "Store",
    });
  });

  it("keeps podcasts, reviews, and creators", () => {
    expect(
      isLikelyBrandChannel({
        title: "The Cold Plunge Podcast",
        description: "I host weekly episodes on recovery and contrast therapy.",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "The Cold Plunge Podcast",
        description: "buy now",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "Home Sauna Reviews",
        description: "buy now",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "Home Sauna Reviews",
        description: "Honest review of Sun Home Saunas. I tried the barrel for 30 days and compared it with two other brands.",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "The Dr. Gundry Podcast",
        description: "shop my favorites",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "Jordan Dorn | Zuma Nutrition",
        description: "merch store",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "Kettlebell Kings Review",
        description: "My honest review of their competition bell. I bought one.",
        brandName: "Kettlebell Kings",
        brandDomain: "kettlebellkings.com",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "Sauna Protocol",
        description: "Welcome. New videos every week on heat and cold.",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "Shop Talk",
        description: "training for your health",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "Costco",
        description: "training for your health",
      })
    ).toEqual({ brand: false, reason: null });

    expect(
      isLikelyBrandChannel({
        title: "Wellness Daily",
        description: "Notes from a long walk. https://bluecubebaths.com",
        brandDomain: "bluecubebaths.com",
      }).brand
    ).toBe(false);
    expect(
      isLikelyBrandChannel({
        title: "Bath Notes",
        description: "Notes on notbluecubebaths.com and bluecubebaths.com.au",
        brandDomain: "bluecubebaths.com",
      }).brand
    ).toBe(false);
  });

  it("does not treat a commercial phrase inside another word as a storefront", () => {
    expect(
      isLikelyBrandChannel({ title: "Lab", description: "buy nowadays and use codec in your edit" }).brand
    ).toBe(false);
    expect(
      isLikelyBrandChannel({ title: "Lab", description: "unofficial website and our production notes" }).brand
    ).toBe(false);
    expect(isLikelyBrandChannel({ title: "Lab", description: "restore your workshop" }).brand).toBe(false);
  });
});
