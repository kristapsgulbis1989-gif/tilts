import { ZeroHash, getAddress } from "ethers";
import { describe, expect, it } from "vitest";
import { ADDRESSES } from "../config/addresses.ts";
import { DIRECTION_IDS } from "../config/directions.ts";
import { capacityState } from "./capacity.ts";
import { readTransparency, readUsedRef } from "./chainReads.ts";
import { formatTransparency } from "./report.ts";

const SK_LIMIT = 50_000n * 10n ** 18n;
const ETH_LIMIT = 500_000_000_000_000_000n;

describe("live public RPC", () => {
  it("reads backing, token metadata, and relayer limits", async () => {
    const snap = await readTransparency();
    console.log(formatTransparency(snap));

    expect(snap.skOnVault).toBeGreaterThanOrEqual(0n);
    expect(snap.wskSupply).toBeGreaterThanOrEqual(0n);
    expect(snap.ethOnVault).toBeGreaterThanOrEqual(0n);
    expect(snap.pethSupply).toBeGreaterThanOrEqual(0n);
    expect(getAddress(snap.vaultSkToken)).toBe(ADDRESSES.pulsechain.sk);
    expect(snap.tokens.wsk).toEqual({ name: "Wrapped SK", symbol: "wSK", decimals: 18 });
    expect(snap.tokens.peth).toEqual({ name: "Private ETH", symbol: "PETH", decimals: 18 });

    expect(snap.limits["sk-to-wsk"].dailyLimit).toBe(SK_LIMIT);
    expect(snap.limits["wsk-to-sk"].dailyLimit).toBe(SK_LIMIT);
    expect(snap.limits["eth-to-peth"].dailyLimit).toBe(ETH_LIMIT);
    expect(snap.limits["peth-to-eth"].dailyLimit).toBe(ETH_LIMIT);

    for (const id of DIRECTION_IDS) {
      const cap = capacityState({ ...snap.limits[id], now: BigInt(snap.readAt) });
      expect(cap.remaining).toBeGreaterThanOrEqual(0n);
      expect(cap.remaining).toBeLessThanOrEqual(snap.limits[id].dailyLimit);
    }

    const used = await readUsedRef("base", ADDRESSES.base.wrappedSk, ZeroHash);
    expect(used).toBe(false);
  }, 120_000);
});
