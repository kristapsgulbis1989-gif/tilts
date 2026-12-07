import { describe, expect, it } from "vitest";
import fallbackJson from "../../public/fees.json";
import { parseFeeConfig, quoteFee, type FeeRoute } from "./fees.ts";

const E = 10n ** 18n;

function config() {
  const parsed = parseFeeConfig(fallbackJson);
  if (!parsed) throw new Error("fees.json failed validation");
  return parsed;
}

function quote(amount: bigint, routeId: keyof ReturnType<typeof config>["routes"], sender: string | null = null) {
  const fees = config();
  return quoteFee(amount, fees.routes[routeId], sender, fees.exemptSenders);
}

describe("relayer fee", () => {
  it("reads the published schedule", () => {
    const fees = config();
    expect(fees.routes.sk_lock_to_wsk_mint.pctBps).toBe(0);
    expect(fees.routes.wsk_burn_to_sk_unlock.pctBps).toBe(0);
    expect(fees.routes.eth_lock_to_peth_mint.pctBps).toBe(10);
    expect(fees.routes.peth_burn_to_eth_unlock.pctBps).toBe(10);
    expect(fees.routes.sk_lock_to_wsk_mint.fixed).toBe(5n * E);
    expect(fees.routes.sk_lock_to_wsk_mint.minAmount).toBe(15n * E);
    expect(fees.routes.wsk_burn_to_sk_unlock.fixed).toBe(3n * E);
    expect(fees.routes.wsk_burn_to_sk_unlock.minAmount).toBe(9n * E);
    expect(fees.exemptSenders).toEqual(["0xD96E208C5d7C038dB721BD56b54b31Cf8D4f82A9"]);
  });

  it("charges a fixed SK fee and no percent", () => {
    expect(quote(100n * E, "sk_lock_to_wsk_mint")).toMatchObject({
      exempt: false,
      belowMin: false,
      percent: 0n,
      total: 5n * E,
      payout: 95n * E,
    });
    expect(quote(10_000n * E, "sk_lock_to_wsk_mint").payout).toBe(9_995n * E);
    expect(quote(14n * E, "sk_lock_to_wsk_mint").belowMin).toBe(true);
    expect(quote(15n * E, "sk_lock_to_wsk_mint")).toMatchObject({ belowMin: false, payout: 10n * E });
  });

  it("charges a fixed wSK fee and no percent", () => {
    expect(quote(100n * E, "wsk_burn_to_sk_unlock")).toMatchObject({
      percent: 0n,
      total: 3n * E,
      payout: 97n * E,
      belowMin: false,
    });
    expect(quote(8n * E, "wsk_burn_to_sk_unlock").belowMin).toBe(true);
    expect(quote(9n * E, "wsk_burn_to_sk_unlock").belowMin).toBe(false);
  });

  it("keeps the 0.1% ETH and PETH fees in wei", () => {
    const milli = 10n ** 15n;
    const eth = quote(milli, "eth_lock_to_peth_mint");
    expect(eth.fixed).toBe(1_000_000_000_000n);
    expect(eth.percent).toBe(1_000_000_000_000n);
    expect(eth.payout).toBe(998_000_000_000_000n);
    expect(eth.belowMin).toBe(false);

    const peth = quote(milli, "peth_burn_to_eth_unlock");
    expect(peth.fixed).toBe(5_000_000_000_000n);
    expect(peth.percent).toBe(1_000_000_000_000n);
    expect(peth.payout).toBe(994_000_000_000_000n);
  });

  it("floors the percent fee", () => {
    const route: FeeRoute = {
      label: "floor",
      token: "ETH",
      decimals: 18,
      pctBps: 10,
      fixed: 0n,
      minAmount: 0n,
    };
    expect(quoteFee(1_999n, route, null, []).percent).toBe(1n);
    expect(quoteFee(1_999n, route, null, []).payout).toBe(1_998n);
  });

  it("exempts the owner from the fee and the minimum", () => {
    const owner = "0xd96e208c5d7c038db721bd56b54b31cf8d4f82a9";
    const result = quote(14n * E, "sk_lock_to_wsk_mint", owner);
    expect(result).toMatchObject({ exempt: true, belowMin: false, total: 0n, payout: 14n * E });
  });

  it("rejects a schedule that is missing a route or has a bad field", () => {
    expect(parseFeeConfig(null)).toBeNull();
    expect(parseFeeConfig({ ...fallbackJson, routes: {} })).toBeNull();
    const broken = structuredClone(fallbackJson) as { routes: { sk_lock_to_wsk_mint: { pctBps: number } } };
    broken.routes.sk_lock_to_wsk_mint.pctBps = 0.1;
    expect(parseFeeConfig(broken)).toBeNull();
  });
});
