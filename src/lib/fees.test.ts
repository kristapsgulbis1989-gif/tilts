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
    expect(fees.routes.sk_lock_to_wsk_mint.pctBps).toBe(40);
    expect(fees.routes.wsk_burn_to_sk_unlock.pctBps).toBe(24);
    expect(fees.routes.eth_lock_to_peth_mint.pctBps).toBe(24);
    expect(fees.routes.peth_burn_to_eth_unlock.pctBps).toBe(40);
    for (const id of Object.keys(fees.routes) as (keyof typeof fees.routes)[]) {
      expect(fees.routes[id].fixed).toBe(0n);
    }
    expect(fees.routes.sk_lock_to_wsk_mint.minAmount).toBe(15n * E);
    expect(fees.routes.wsk_burn_to_sk_unlock.minAmount).toBe(9n * E);
    expect(fees.routes.eth_lock_to_peth_mint.minAmount).toBe(3_000_000_000_000n);
    expect(fees.routes.peth_burn_to_eth_unlock.minAmount).toBe(15_000_000_000_000n);
    expect(fees.exemptSenders).toEqual(["0xD96E208C5d7C038dB721BD56b54b31Cf8D4f82A9"]);
  });

  it("charges 0.4% on SK -> wSK from bps with no fixed fee", () => {
    expect(quote(1000n * E, "sk_lock_to_wsk_mint")).toMatchObject({
      exempt: false,
      belowMin: false,
      fixed: 0n,
      percent: 4n * E,
      total: 4n * E,
      payout: 996n * E,
    });
    expect(quote(14n * E, "sk_lock_to_wsk_mint").belowMin).toBe(true);
    expect(quote(15n * E, "sk_lock_to_wsk_mint")).toMatchObject({ belowMin: false, payout: 14_940_000_000_000_000_000n });
  });

  it("charges 0.24% on wSK -> SK from bps with no fixed fee", () => {
    expect(quote(996n * E, "wsk_burn_to_sk_unlock")).toMatchObject({
      fixed: 0n,
      total: 2_390_400_000_000_000_000n,
      payout: 993_609_600_000_000_000_000n,
      belowMin: false,
    });
    expect(quote(8n * E, "wsk_burn_to_sk_unlock").belowMin).toBe(true);
    expect(quote(9n * E, "wsk_burn_to_sk_unlock").belowMin).toBe(false);
  });

  it("charges 0.24% ETH and 0.4% PETH fees in wei", () => {
    const milli = 10n ** 15n;
    const eth = quote(milli, "eth_lock_to_peth_mint");
    expect(eth.fixed).toBe(0n);
    expect(eth.percent).toBe(2_400_000_000_000n);
    expect(eth.payout).toBe(997_600_000_000_000n);
    expect(eth.belowMin).toBe(false);

    const peth = quote(milli, "peth_burn_to_eth_unlock");
    expect(peth.fixed).toBe(0n);
    expect(peth.percent).toBe(4_000_000_000_000n);
    expect(peth.payout).toBe(996_000_000_000_000n);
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
