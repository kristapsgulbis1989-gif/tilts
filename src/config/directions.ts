import { ADDRESSES } from "./addresses.ts";
import type { ChainKey } from "./chains.ts";

export const DIRECTION_IDS = ["sk-to-wsk", "wsk-to-sk", "eth-to-peth", "peth-to-eth"] as const;

export type DirectionId = (typeof DIRECTION_IDS)[number];

export type AssetSymbol = "SK" | "wSK" | "ETH" | "PETH";

export interface Direction {
  id: DirectionId;
  source: ChainKey;
  destination: ChainKey;
  sourceSymbol: AssetSymbol;
  destSymbol: AssetSymbol;
  /** native ETH on Base, otherwise an ERC-20. */
  spendKind: "erc20" | "native";
  /** Destination contract whose dailyLimit / usedRef the relayer uses. */
  limitChain: ChainKey;
  limitContract: string;
  completion: "mint" | "unlock";
  sourceContract: string;
  sourceEvent: "Locked" | "BridgeBurn";
  destContract: string;
}

export const DIRECTIONS: Record<DirectionId, Direction> = {
  "sk-to-wsk": {
    id: "sk-to-wsk",
    source: "pulsechain",
    destination: "base",
    sourceSymbol: "SK",
    destSymbol: "wSK",
    spendKind: "erc20",
    limitChain: "base",
    limitContract: ADDRESSES.base.wrappedSk,
    completion: "mint",
    sourceContract: ADDRESSES.pulsechain.bridgeVault,
    sourceEvent: "Locked",
    destContract: ADDRESSES.base.wrappedSk,
  },
  "wsk-to-sk": {
    id: "wsk-to-sk",
    source: "base",
    destination: "pulsechain",
    sourceSymbol: "wSK",
    destSymbol: "SK",
    spendKind: "erc20",
    limitChain: "pulsechain",
    limitContract: ADDRESSES.pulsechain.bridgeVault,
    completion: "unlock",
    sourceContract: ADDRESSES.base.wrappedSk,
    sourceEvent: "BridgeBurn",
    destContract: ADDRESSES.pulsechain.bridgeVault,
  },
  "eth-to-peth": {
    id: "eth-to-peth",
    source: "base",
    destination: "pulsechain",
    sourceSymbol: "ETH",
    destSymbol: "PETH",
    spendKind: "native",
    limitChain: "pulsechain",
    limitContract: ADDRESSES.pulsechain.privateEth,
    completion: "mint",
    sourceContract: ADDRESSES.base.ethVault,
    sourceEvent: "Locked",
    destContract: ADDRESSES.pulsechain.privateEth,
  },
  "peth-to-eth": {
    id: "peth-to-eth",
    source: "pulsechain",
    destination: "base",
    sourceSymbol: "PETH",
    destSymbol: "ETH",
    spendKind: "erc20",
    limitChain: "base",
    limitContract: ADDRESSES.base.ethVault,
    completion: "unlock",
    sourceContract: ADDRESSES.pulsechain.privateEth,
    sourceEvent: "BridgeBurn",
    destContract: ADDRESSES.base.ethVault,
  },
};

export function isDirectionId(value: unknown): value is DirectionId {
  return typeof value === "string" && (DIRECTION_IDS as readonly string[]).includes(value);
}
