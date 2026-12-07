import { getAddress } from "ethers";
import type { DirectionId } from "../config/directions.ts";
import fallbackJson from "../../public/fees.json";

export const FEE_ROUTE_IDS = [
  "sk_lock_to_wsk_mint",
  "wsk_burn_to_sk_unlock",
  "eth_lock_to_peth_mint",
  "peth_burn_to_eth_unlock",
] as const;

export type FeeRouteId = (typeof FEE_ROUTE_IDS)[number];

export const FEE_ROUTE_BY_DIRECTION: Record<DirectionId, FeeRouteId> = {
  "sk-to-wsk": "sk_lock_to_wsk_mint",
  "wsk-to-sk": "wsk_burn_to_sk_unlock",
  "eth-to-peth": "eth_lock_to_peth_mint",
  "peth-to-eth": "peth_burn_to_eth_unlock",
};

export interface FeeRoute {
  label: string;
  token: string;
  decimals: 18;
  pctBps: number;
  fixed: bigint;
  minAmount: bigint;
}

export interface FeeConfig {
  version: number;
  description: string;
  exemptSenders: readonly string[];
  routes: Record<FeeRouteId, FeeRoute>;
}

export interface FeeQuote {
  exempt: boolean;
  belowMin: boolean;
  fixed: bigint;
  percent: bigint;
  total: bigint;
  payout: bigint;
  minAmount: bigint;
  pctBps: number;
}

function parseWei(value: unknown): bigint | null {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  return BigInt(value);
}

function parseRoute(value: unknown): FeeRoute | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const fixed = parseWei(row.fixed);
  const minAmount = parseWei(row.minAmount);
  if (fixed === null || minAmount === null) return null;
  if (typeof row.pctBps !== "number" || !Number.isInteger(row.pctBps) || row.pctBps < 0 || row.pctBps > 10_000) {
    return null;
  }
  if (row.decimals !== 18) return null;
  if (typeof row.token !== "string" || row.token.length === 0) return null;
  if (typeof row.label !== "string") return null;
  return { label: row.label, token: row.token, decimals: 18, pctBps: row.pctBps, fixed, minAmount };
}

/** Returns null when the document is not a usable fee schedule. */
export function parseFeeConfig(value: unknown): FeeConfig | null {
  if (!value || typeof value !== "object") return null;
  const doc = value as Record<string, unknown>;
  if (typeof doc.version !== "number" || !Number.isInteger(doc.version)) return null;
  if (typeof doc.description !== "string") return null;
  if (!Array.isArray(doc.exemptSenders)) return null;
  const exemptSenders: string[] = [];
  for (const entry of doc.exemptSenders) {
    if (typeof entry !== "string") return null;
    try {
      exemptSenders.push(getAddress(entry));
    } catch {
      return null;
    }
  }
  if (!doc.routes || typeof doc.routes !== "object") return null;
  const routes = doc.routes as Record<string, unknown>;
  const parsed = {} as Record<FeeRouteId, FeeRoute>;
  for (const id of FEE_ROUTE_IDS) {
    const route = parseRoute(routes[id]);
    if (!route) return null;
    parsed[id] = route;
  }
  return { version: doc.version, description: doc.description, exemptSenders, routes: parsed };
}

export function sameAddress(left: string, right: string): boolean {
  try {
    return getAddress(left) === getAddress(right);
  } catch {
    return false;
  }
}

/**
 * payout = amount - fixed - floor(amount * pctBps / 10000).
 * Exempt senders pay nothing and ignore the minimum.
 * Amounts below minAmount are not relayed automatically.
 */
export function quoteFee(
  amount: bigint,
  route: FeeRoute,
  sender: string | null,
  exemptSenders: readonly string[],
): FeeQuote {
  const exempt = sender !== null && exemptSenders.some((entry) => sameAddress(entry, sender));
  if (exempt) {
    return {
      exempt: true,
      belowMin: false,
      fixed: 0n,
      percent: 0n,
      total: 0n,
      payout: amount > 0n ? amount : 0n,
      minAmount: route.minAmount,
      pctBps: route.pctBps,
    };
  }
  const percent = (amount * BigInt(route.pctBps)) / 10_000n;
  const total = route.fixed + percent;
  const payout = amount > total ? amount - total : 0n;
  return {
    exempt: false,
    belowMin: amount < route.minAmount,
    fixed: route.fixed,
    percent,
    total,
    payout,
    minAmount: route.minAmount,
    pctBps: route.pctBps,
  };
}

function mustParse(value: unknown): FeeConfig {
  const parsed = parseFeeConfig(value);
  if (!parsed) throw new Error("Bundled fees.json is invalid");
  return parsed;
}

/** Build-time copy used when the runtime fetch fails. */
export const FALLBACK_FEES: FeeConfig = mustParse(fallbackJson);

let inflight: Promise<FeeConfig> | null = null;

/** Fetch `/fees.json` with no cache. Invalid or failed responses keep the bundled copy. */
export function loadFeeConfig(): Promise<FeeConfig> {
  if (!inflight) {
    inflight = fetchFeeConfig();
  }
  return inflight;
}

async function fetchFeeConfig(): Promise<FeeConfig> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}fees.json`, { cache: "no-store" });
    if (!response.ok) return FALLBACK_FEES;
    return parseFeeConfig(await response.json()) ?? FALLBACK_FEES;
  } catch {
    return FALLBACK_FEES;
  }
}
