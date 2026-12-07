import { getAddress } from "ethers";
import { isDirectionId } from "../config/directions.ts";
import { TRANSFER_STATUSES, type StoredTransfer, type TransferStatus } from "./tracker.ts";

const KEY = "tilts.transfers.v1";

function isHash(value: unknown): value is string {
  return typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value);
}

function isStatus(value: unknown): value is TransferStatus {
  return typeof value === "string" && (TRANSFER_STATUSES as readonly string[]).includes(value);
}

export function parseStored(raw: unknown): StoredTransfer[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredTransfer[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || row.id.length > 80) continue;
    if (!isDirectionId(row.direction)) continue;
    if (!isHash(row.sourceTxHash)) continue;
    if (!(row.logIndex === null || (typeof row.logIndex === "number" && Number.isInteger(row.logIndex)))) continue;
    if (!(row.ref === null || isHash(row.ref))) continue;
    if (typeof row.amount !== "string" || !/^\d+$/.test(row.amount)) continue;
    if (typeof row.recipient !== "string" || typeof row.sender !== "string") continue;
    let recipient: string;
    let sender: string;
    try {
      recipient = getAddress(row.recipient);
      sender = getAddress(row.sender);
    } catch {
      continue;
    }
    if (typeof row.createdAt !== "number" || !Number.isFinite(row.createdAt)) continue;
    if (!isStatus(row.status)) continue;
    if (typeof row.confirmations !== "number" || !Number.isFinite(row.confirmations)) continue;
    if (!(row.sourceBlock === null || (typeof row.sourceBlock === "number" && Number.isFinite(row.sourceBlock)))) {
      continue;
    }
    if (!(row.destTxHash === null || isHash(row.destTxHash))) continue;
    out.push({
      id: row.id,
      direction: row.direction,
      sourceTxHash: row.sourceTxHash.toLowerCase(),
      logIndex: row.logIndex,
      ref: row.ref ? row.ref.toLowerCase() : null,
      amount: row.amount,
      recipient,
      sender,
      createdAt: row.createdAt,
      status: row.status,
      confirmations: row.confirmations,
      sourceBlock: row.sourceBlock,
      destTxHash: row.destTxHash ? row.destTxHash.toLowerCase() : null,
    });
  }
  return out.slice(0, 40);
}

export function loadTransfers(): StoredTransfer[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    return parseStored(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export function saveTransfers(items: readonly StoredTransfer[]): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(items));
}
