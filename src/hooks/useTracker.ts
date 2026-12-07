import { getAddress } from "ethers";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHAIN_KEYS } from "../config/chains.ts";
import { DIRECTIONS, DIRECTION_IDS } from "../config/directions.ts";
import { findDestinationTx, readUsedRefForDirection, receiptLogs } from "../lib/chainReads.ts";
import { parseBridgeLogs } from "../lib/logs.ts";
import { computeRef } from "../lib/ref.ts";
import { getBlockNumber, getReceipt } from "../lib/rpc.ts";
import { loadTransfers, saveTransfers } from "../lib/storage.ts";
import {
  advanceTransfer,
  createPending,
  replaceTransfer,
  type StoredTransfer,
  type TrackerIo,
} from "../lib/tracker.ts";

const io: TrackerIo = {
  async getReceipt(chain, hash) {
    const receipt = await getReceipt(chain, hash);
    if (!receipt) return null;
    return {
      status: Number(receipt.status ?? 0),
      blockNumber: receipt.blockNumber,
      logs: receiptLogs(receipt.logs),
    };
  },
  getBlockNumber,
  usedRef: (direction, ref) => readUsedRefForDirection(direction, ref),
  async findDestTx(item) {
    if (!item.ref) return null;
    return findDestinationTx({ direction: item.direction, ref: item.ref, recipient: item.recipient });
  },
};

function needsPoll(item: StoredTransfer): boolean {
  if (item.status === "pending" || item.status === "confirming" || item.status === "relayer") return true;
  return item.status === "completed" && !item.destTxHash;
}

function unchanged(prev: readonly StoredTransfer[], next: readonly StoredTransfer[]): boolean {
  if (prev.length !== next.length) return false;
  return prev.every((item, index) => JSON.stringify(item) === JSON.stringify(next[index]));
}

export function useTracker() {
  const [items, setItems] = useState<StoredTransfer[]>(() => loadTransfers());
  const itemsRef = useRef(items);
  const tickRef = useRef<() => void>(() => {});
  const destSearches = useRef(new Map<string, number>());

  useEffect(() => {
    itemsRef.current = items;
    saveTransfers(items);
  }, [items]);

  const add = useCallback((item: StoredTransfer) => {
    setItems((prev) => replaceTransfer(prev, item.id, [item]));
    window.setTimeout(() => tickRef.current(), 400);
  }, []);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const searchAgain = useCallback((id: string) => {
    destSearches.current.delete(id);
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, destTxHash: null } : item)));
    window.setTimeout(() => tickRef.current(), 50);
  }, []);

  useEffect(() => {
    let stopped = false;
    let running = false;

    const tick = async () => {
      if (running || stopped) return;
      running = true;
      try {
        const snapshot = itemsRef.current.filter(needsPoll);
        for (const item of snapshot) {
          if (stopped) return;
          if (item.status === "completed" && !item.destTxHash) {
            const tries = destSearches.current.get(item.id) ?? 0;
            if (tries >= 2) continue;
            destSearches.current.set(item.id, tries + 1);
          }
          try {
            const produced = await advanceTransfer(item, io);
            if (stopped) return;
            setItems((prev) => {
              const next = replaceTransfer(prev, item.id, produced);
              return unchanged(prev, next) ? prev : next;
            });
          } catch {
            // Keep the stored card when an RPC call fails.
          }
        }
      } finally {
        running = false;
      }
    };

    tickRef.current = () => void tick();
    void tick();
    const id = window.setInterval(() => void tick(), 8_000);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, []);

  const trackHash = useCallback(async (hash: string): Promise<"ok" | "invalid" | "missing"> => {
    const trimmed = hash.trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(trimmed)) return "invalid";
    const normalized = trimmed.toLowerCase();
    for (const chain of CHAIN_KEYS) {
      const receipt = await getReceipt(chain, normalized);
      if (!receipt) continue;
      const logs = receiptLogs(receipt.logs);
      const found: StoredTransfer[] = [];
      for (const direction of DIRECTION_IDS) {
        if (DIRECTIONS[direction].source !== chain) continue;
        const parsed = parseBridgeLogs(direction, logs);
        if (parsed.length === 0) continue;
        const indexes = parsed.map((log) => log.logIndex);
        for (const row of parsed) {
          found.push({
            id: parsed.length > 1 ? `${normalized}:${row.logIndex}` : normalized,
            direction,
            sourceTxHash: normalized,
            logIndex: row.logIndex,
            ref: computeRef(normalized, indexes, row.logIndex),
            amount: row.amount.toString(),
            recipient: getAddress(row.recipient),
            sender: getAddress(row.sender),
            createdAt: Date.now(),
            status: "pending",
            confirmations: 0,
            sourceBlock: receipt.blockNumber,
            destTxHash: null,
          });
        }
      }
      if (found.length > 0) {
        setItems((prev) => {
          let next = [...prev];
          for (const item of found) next = replaceTransfer(next, item.id, [item]);
          return next;
        });
        window.setTimeout(() => tickRef.current(), 50);
        return "ok";
      }
    }
    return "missing";
  }, []);

  return { items, add, dismiss, searchAgain, trackHash, createPending };
}
