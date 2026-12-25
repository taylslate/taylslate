import { describe, expect, it, vi, beforeEach } from "vitest";

const { stripe } = vi.hoisted(() => ({
  stripe: {
    customers: {
      retrieve: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("@/lib/stripe/server", () => ({ stripe }));

import {
  TAX_LOCATION_ERROR,
  TaxLocationError,
  hasTaxAddress,
  isTaxLocationError,
  parseBillingAddress,
  requireCustomerTaxAddress,
  saveCustomerBillingAddress,
} from "./tax-address";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("parseBillingAddress", () => {
  it("accepts a complete US address", () => {
    expect(
      parseBillingAddress({
        line1: " 1 Main St ",
        city: "Salt Lake City",
        state: "UT",
        postal_code: "84101",
        country: "us",
      })
    ).toEqual({
      line1: "1 Main St",
      city: "Salt Lake City",
      state: "UT",
      postal_code: "84101",
      country: "US",
    });
  });

  it("rejects a US address with no state", () => {
    expect(
      parseBillingAddress({
        line1: "1 Main St",
        city: "Salt Lake City",
        postal_code: "84101",
        country: "US",
      })
    ).toBeNull();
  });
});

describe("hasTaxAddress", () => {
  it("is false when Stripe has no address", () => {
    expect(hasTaxAddress(null)).toBe(false);
  });
});

describe("isTaxLocationError", () => {
  it("matches Stripe's tax location code and the typed error", () => {
    expect(isTaxLocationError(new TaxLocationError())).toBe(true);
    expect(
      isTaxLocationError({ code: "customer_tax_location_invalid", message: "nope" })
    ).toBe(true);
    expect(isTaxLocationError(new Error("card declined"))).toBe(false);
  });
});

describe("saveCustomerBillingAddress", () => {
  it("writes the address onto the Stripe customer", async () => {
    stripe.customers.update.mockResolvedValueOnce({ id: "cus_1" });
    await saveCustomerBillingAddress("cus_1", {
      line1: "1 Main St",
      city: "Salt Lake City",
      state: "UT",
      postal_code: "84101",
      country: "US",
    });
    expect(stripe.customers.update).toHaveBeenCalledWith("cus_1", {
      address: {
        line1: "1 Main St",
        line2: undefined,
        city: "Salt Lake City",
        state: "UT",
        postal_code: "84101",
        country: "US",
      },
    });
  });
});

describe("requireCustomerTaxAddress", () => {
  it("throws a user-facing error when the customer has no address", async () => {
    stripe.customers.retrieve.mockResolvedValueOnce({ id: "cus_1", address: null });
    await expect(requireCustomerTaxAddress("cus_1")).rejects.toThrow(TAX_LOCATION_ERROR);
  });

  it("passes when the customer already has a tax address", async () => {
    stripe.customers.retrieve.mockResolvedValueOnce({
      id: "cus_1",
      address: {
        line1: "1 Main St",
        city: "Salt Lake City",
        state: "UT",
        postal_code: "84101",
        country: "US",
      },
    });
    await expect(requireCustomerTaxAddress("cus_1")).resolves.toBeUndefined();
  });
});
