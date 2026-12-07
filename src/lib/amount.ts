import { parseUnits } from "ethers";

export const ETH_GAS_RESERVE = 30_000_000_000_000n;

export type AmountParse =
  | { ok: true; value: bigint }
  | { ok: false; reason: "empty" | "invalid" | "decimals" | "zero" };

/** Accepts a dot or a single comma as the decimal separator. Rejects exponents. */
export function parseAmount(raw: string): AmountParse {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (trimmed.includes(",") && trimmed.includes(".")) return { ok: false, reason: "invalid" };
  const normalized = trimmed.includes(",") ? trimmed.replace(",", ".") : trimmed;
  if (!/^\d+(\.\d+)?$/.test(normalized)) return { ok: false, reason: "invalid" };
  const fraction = normalized.split(".")[1];
  if (fraction && fraction.length > 18) return { ok: false, reason: "decimals" };
  try {
    const value = parseUnits(normalized, 18);
    if (value === 0n) return { ok: false, reason: "zero" };
    return { ok: true, value };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

export function maxSpendable(kind: "erc20" | "native", balance: bigint): bigint {
  if (balance <= 0n) return 0n;
  if (kind !== "native") return balance;
  return balance > ETH_GAS_RESERVE ? balance - ETH_GAS_RESERVE : 0n;
}
