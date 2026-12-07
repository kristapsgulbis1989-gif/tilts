import { parseUnits } from "ethers";

export const ETH_GAS_RESERVE = 30_000_000_000_000n;

export type AmountParse =
  | { ok: true; value: bigint }
  | { ok: false; reason: "empty" | "invalid" | "decimals" | "zero" };

const SPACES = /[\s\u00a0\u2007\u2009\u202f\u3000]+/g;

/**
 * Accepts "." or "," as the decimal mark, and strips spaces or grouping
 * separators when that reading is unambiguous. A single "." or "," is the
 * decimal mark ("0.001", "1,5"). A repeated separator in groups of three is
 * a thousands separator; if the final group is not three digits, that last
 * mark is the decimal. When both marks appear, the rightmost is the decimal.
 * Rejects exponents.
 */
export function parseAmount(raw: string): AmountParse {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (/[eE]/.test(trimmed)) return { ok: false, reason: "invalid" };
  const compact = trimmed.replace(SPACES, "");
  if (!compact) return { ok: false, reason: "empty" };
  const normalized = normalizeDecimal(compact);
  if (normalized === null || !/^\d+(\.\d+)?$/.test(normalized)) return { ok: false, reason: "invalid" };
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

function normalizeDecimal(compact: string): string | null {
  const lastDot = compact.lastIndexOf(".");
  const lastComma = compact.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalSep = lastDot > lastComma ? "." : ",";
    const groupSep = decimalSep === "." ? "," : ".";
    const parts = compact.split(decimalSep);
    if (parts.length !== 2) return null;
    const [intRaw, frac] = parts;
    if (!intRaw || !/^\d+$/.test(frac)) return null;
    const intPart = stripGroups(intRaw, groupSep);
    return intPart === null ? null : `${intPart}.${frac}`;
  }

  const sep = lastComma >= 0 ? "," : lastDot >= 0 ? "." : null;
  if (sep === null) return /^\d+$/.test(compact) ? compact : null;
  const pieces = compact.split(sep);
  if (pieces.some((piece) => !/^\d+$/.test(piece))) return null;
  if (pieces.length === 2) return `${pieces[0]}.${pieces[1]}`;

  const last = pieces[pieces.length - 1] ?? "";
  const middle = pieces.slice(1, -1);
  if (!middle.every((piece) => piece.length === 3)) return null;
  if (last.length === 3) return pieces.join("");
  return `${[pieces[0], ...middle].join("")}.${last}`;
}

function stripGroups(intRaw: string, groupSep: string): string | null {
  if (!intRaw.includes(groupSep)) return /^\d+$/.test(intRaw) ? intRaw : null;
  const pieces = intRaw.split(groupSep);
  if (pieces.length < 2 || pieces.some((piece) => !/^\d+$/.test(piece))) return null;
  if (!pieces.slice(1).every((piece) => piece.length === 3)) return null;
  return pieces.join("");
}

export function maxSpendable(kind: "erc20" | "native", balance: bigint): bigint {
  if (balance <= 0n) return 0n;
  if (kind !== "native") return balance;
  return balance > ETH_GAS_RESERVE ? balance - ETH_GAS_RESERVE : 0n;
}

/**
 * Largest amount Max may fill: the spendable balance, or the remaining
 * relayer capacity when that is lower. An unset limit is not a zero cap.
 * Native ETH keeps the gas reserve inside maxSpendable.
 */
export function maxBridgeAmount(
  kind: "erc20" | "native",
  balance: bigint,
  cap: { remaining: bigint; limitUnset: boolean } | null,
): bigint {
  const spendable = maxSpendable(kind, balance);
  if (!cap || cap.limitUnset || cap.remaining >= spendable) return spendable;
  return cap.remaining > 0n ? cap.remaining : 0n;
}
