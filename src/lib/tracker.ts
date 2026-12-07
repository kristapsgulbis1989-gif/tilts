import { getAddress } from "ethers";
import { CHAINS, type ChainKey } from "../config/chains.ts";
import { DIRECTIONS, type DirectionId } from "../config/directions.ts";
import type { ChainLog } from "./logs.ts";
import { parseBridgeLogs } from "./logs.ts";
import { computeRef } from "./ref.ts";

export const TRANSFER_STATUSES = [
  "pending",
  "confirming",
  "relayer",
  "completed",
  "reverted",
  "missing-event",
] as const;

export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export interface StoredTransfer {
  id: string;
  direction: DirectionId;
  sourceTxHash: string;
  logIndex: number | null;
  ref: string | null;
  amount: string;
  recipient: string;
  sender: string;
  createdAt: number;
  status: TransferStatus;
  confirmations: number;
  sourceBlock: number | null;
  destTxHash: string | null;
}

export interface ReceiptSnapshot {
  status: number;
  blockNumber: number;
  logs: ChainLog[];
}

export interface TrackerIo {
  getReceipt(chain: ChainKey, hash: string): Promise<ReceiptSnapshot | null>;
  getBlockNumber(chain: ChainKey): Promise<number>;
  usedRef(direction: DirectionId, ref: string): Promise<boolean>;
  findDestTx(item: StoredTransfer): Promise<string | null>;
}

export function createPending(input: {
  direction: DirectionId;
  sourceTxHash: string;
  amount: bigint;
  recipient: string;
  sender: string;
}): StoredTransfer {
  const hash = input.sourceTxHash.toLowerCase();
  return {
    id: hash,
    direction: input.direction,
    sourceTxHash: hash,
    logIndex: null,
    ref: null,
    amount: input.amount.toString(),
    recipient: getAddress(input.recipient),
    sender: getAddress(input.sender),
    createdAt: Date.now(),
    status: "pending",
    confirmations: 0,
    sourceBlock: null,
    destTxHash: null,
  };
}

export function replaceTransfer(
  list: readonly StoredTransfer[],
  previousId: string,
  produced: readonly StoredTransfer[],
): StoredTransfer[] {
  const map = new Map<string, StoredTransfer>();
  for (const item of list) {
    if (item.id !== previousId) map.set(item.id, item);
  }
  for (const item of produced) map.set(item.id, item);
  return [...map.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 40);
}

export async function advanceTransfer(item: StoredTransfer, io: TrackerIo): Promise<StoredTransfer[]> {
  if (item.status === "reverted" || item.status === "missing-event") return [item];
  if (item.status === "completed") {
    if (item.destTxHash || !item.ref) return [item];
    try {
      const destTxHash = await io.findDestTx(item);
      return [{ ...item, destTxHash }];
    } catch {
      return [item];
    }
  }

  const config = DIRECTIONS[item.direction];
  const receipt = await io.getReceipt(config.source, item.sourceTxHash);
  if (!receipt) return [{ ...item, status: "pending" }];
  if (receipt.status === 0) {
    return [{ ...item, status: "reverted", sourceBlock: receipt.blockNumber }];
  }

  const parsed = parseBridgeLogs(item.direction, receipt.logs);
  if (parsed.length === 0) {
    return [{ ...item, status: "missing-event", sourceBlock: receipt.blockNumber }];
  }

  const indexes = parsed.map((log) => log.logIndex);
  const chosen = item.logIndex == null ? parsed : parsed.filter((log) => log.logIndex === item.logIndex);
  const rows = chosen.length > 0 ? chosen : parsed;
  const head = await io.getBlockNumber(config.source);
  const confirmations = Math.max(0, head - receipt.blockNumber + 1);
  const required = CHAINS[config.source].confirmations;
  const multiple = parsed.length > 1;
  const out: StoredTransfer[] = [];

  for (const row of rows) {
    const ref = computeRef(item.sourceTxHash, indexes, row.logIndex);
    const next: StoredTransfer = {
      ...item,
      id: multiple ? `${item.sourceTxHash}:${row.logIndex}` : item.id,
      logIndex: row.logIndex,
      ref,
      amount: row.amount.toString(),
      recipient: getAddress(row.recipient),
      sender: getAddress(row.sender),
      sourceBlock: receipt.blockNumber,
      confirmations,
      destTxHash: item.destTxHash,
    };
    if (confirmations < required) {
      out.push({ ...next, status: "confirming" });
      continue;
    }
    const done = await io.usedRef(item.direction, ref);
    if (!done) {
      out.push({ ...next, status: "relayer" });
      continue;
    }
    let destTxHash = next.destTxHash;
    if (!destTxHash) {
      try {
        destTxHash = await io.findDestTx({ ...next, status: "completed" });
      } catch {
        destTxHash = null;
      }
    }
    out.push({ ...next, status: "completed", destTxHash });
  }
  return out;
}
