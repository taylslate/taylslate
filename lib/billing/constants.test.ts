import { afterEach, describe, expect, it, vi } from "vitest";
import { getPriceMap, getStripeEnv } from "./constants";

const ORIGINAL_ENV = process.env.STRIPE_ENV;
const ORIGINAL_KEY = process.env.STRIPE_SECRET_KEY;

const SANDBOX = {
  starterBase: "price_1Ulx9gFwAaCc9OhA7vVYw7hM",
  operatorBase: "price_1Ulx9iFwAaCc9OhAS4IKS8zl",
  operatorSeat: "price_1Ulx9jFwAaCc9OhAyEkbZ5mI",
  agencyBase: "price_1Ulx9kFwAaCc9OhANRL1bKR4",
  agencySeat: "price_1Ulx9mFwAaCc9OhAgO337nLs",
};

const PRODUCTION = {
  starterBase: "price_1UlxJsFwAaCc9OhAcOhuVPEM",
  operatorBase: "price_1UlxKzFwAaCc9OhAS92cZ9HV",
  operatorSeat: "price_production_operator_seat_unset",
  agencyBase: "price_production_agency_base_unset",
  agencySeat: "price_production_agency_seat_unset",
};

function setEnv(stripeEnv: string | undefined, secretKey: string | undefined) {
  if (stripeEnv === undefined) delete process.env.STRIPE_ENV;
  else process.env.STRIPE_ENV = stripeEnv;
  if (secretKey === undefined) delete process.env.STRIPE_SECRET_KEY;
  else process.env.STRIPE_SECRET_KEY = secretKey;
}

afterEach(() => {
  if (ORIGINAL_ENV === undefined) delete process.env.STRIPE_ENV;
  else process.env.STRIPE_ENV = ORIGINAL_ENV;
  if (ORIGINAL_KEY === undefined) delete process.env.STRIPE_SECRET_KEY;
  else process.env.STRIPE_SECRET_KEY = ORIGINAL_KEY;
  vi.restoreAllMocks();
});

describe("price maps", () => {
  it("holds the sandbox price ids", () => {
    expect(getPriceMap("sandbox")).toEqual(SANDBOX);
  });

  it("holds the production Pilot and Scale ids and leaves seat and agency unset", () => {
    expect(() => getPriceMap("production")).not.toThrow();
    expect(getPriceMap("production")).toEqual(PRODUCTION);
  });

  it("does not throw when the production map is read for Pilot and Scale checkout", () => {
    const prices = getPriceMap("production");
    expect(prices.starterBase.startsWith("price_")).toBe(true);
    expect(prices.operatorBase.startsWith("price_")).toBe(true);
    expect(prices.starterBase).not.toContain("unset");
    expect(prices.operatorBase).not.toContain("unset");
  });
});

describe("getStripeEnv", () => {
  it("uses an explicit env when it matches the key", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    setEnv("production", "sk_live_unit_test_key");
    expect(getStripeEnv()).toBe("production");
    setEnv("sandbox", "sk_test_unit_test_key");
    expect(getStripeEnv()).toBe("sandbox");
    setEnv("sandbox", undefined);
    expect(getStripeEnv()).toBe("sandbox");
    setEnv("sandbox", "");
    expect(getStripeEnv()).toBe("sandbox");
    setEnv("sandbox", "rk_test_unit_test_key");
    expect(getStripeEnv()).toBe("sandbox");
    setEnv("production", "rk_live_unit_test_key");
    expect(getStripeEnv()).toBe("production");
    expect(spy).not.toHaveBeenCalled();
  });

  it("infers production from sk_live_ and rk_live_ when STRIPE_ENV is unset", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    setEnv(undefined, "sk_live_unit_test_key");
    expect(getStripeEnv()).toBe("production");
    expect(getPriceMap().starterBase).toBe(PRODUCTION.starterBase);
    setEnv(undefined, "rk_live_unit_test_key");
    expect(getStripeEnv()).toBe("production");
    expect(getPriceMap().operatorBase).toBe(PRODUCTION.operatorBase);
    expect(spy).not.toHaveBeenCalled();
  });

  it("infers sandbox from any other key, including a missing key", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const key of [undefined, "", "sk_test_unit_test_key", "rk_test_unit_test_key", "sk_live", "not-a-key"]) {
      setEnv(undefined, key);
      expect(getStripeEnv()).toBe("sandbox");
      expect(getPriceMap().starterBase).toBe(SANDBOX.starterBase);
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("ignores an unrecognized STRIPE_ENV and infers from the key", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    setEnv("prod", "sk_live_unit_test_key");
    expect(getStripeEnv()).toBe("production");
    setEnv("PRODUCTION", "sk_test_unit_test_key");
    expect(getStripeEnv()).toBe("sandbox");
    setEnv("sandbox ", "sk_live_unit_test_key");
    expect(getStripeEnv()).toBe("production");
    setEnv("", "rk_live_unit_test_key");
    expect(getStripeEnv()).toBe("production");
    expect(spy).not.toHaveBeenCalled();
  });

  it("logs and uses the key prefix when STRIPE_ENV contradicts it", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const liveKey = "sk_live_unit_test_not_a_real_secret";
    const testKey = "sk_test_unit_test_not_a_real_secret";

    setEnv("sandbox", liveKey);
    expect(getStripeEnv()).toBe("production");
    expect(getPriceMap().starterBase).toBe(PRODUCTION.starterBase);

    setEnv("sandbox", "rk_live_unit_test_not_a_real_secret");
    expect(getStripeEnv()).toBe("production");

    setEnv("production", testKey);
    expect(getStripeEnv()).toBe("sandbox");
    expect(getPriceMap().operatorBase).toBe(SANDBOX.operatorBase);

    setEnv("production", "rk_test_unit_test_not_a_real_secret");
    expect(getStripeEnv()).toBe("sandbox");

    setEnv("production", undefined);
    expect(getStripeEnv()).toBe("sandbox");

    setEnv("production", "not-a-key");
    expect(getStripeEnv()).toBe("sandbox");

    const logged = spy.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
    // Six direct getStripeEnv calls, plus two getPriceMap calls that read the env again.
    expect(spy).toHaveBeenCalledTimes(8);
    expect(logged).toContain("[getStripeEnv]");
    expect(logged).toContain("contradicts the secret key");
    expect(logged).not.toContain(liveKey);
    expect(logged).not.toContain(testKey);
    expect(logged).not.toContain("sk_live_");
    expect(logged).not.toContain("sk_test_");
    expect(logged).not.toContain("rk_live_");
    expect(logged).not.toContain("rk_test_");
  });

  it("lets an explicit argument to getPriceMap bypass env inference", () => {
    setEnv("sandbox", "sk_live_unit_test_key");
    expect(getPriceMap("sandbox")).toEqual(SANDBOX);
    expect(getPriceMap("production")).toEqual(PRODUCTION);
  });
});
