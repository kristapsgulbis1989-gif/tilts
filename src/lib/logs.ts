import type { DirectionId } from "../config/directions.ts";
import { DIRECTIONS } from "../config/directions.ts";
import { bridgeVaultIface, ethVaultIface, privateEthIface, wrappedSkIface } from "./abi.ts";

export interface ChainLog {
  address: string;
  topics: readonly string[];
  data: string;
  index: number;
  removed?: boolean;
}

export interface ParsedBridgeLog {
  logIndex: number;
  sender: string;
  recipient: string;
  amount: bigint;
}

function ifaceFor(direction: DirectionId) {
  switch (direction) {
    case "sk-to-wsk":
      return bridgeVaultIface;
    case "wsk-to-sk":
      return wrappedSkIface;
    case "eth-to-peth":
      return ethVaultIface;
    case "peth-to-eth":
      return privateEthIface;
  }
}

export function parseBridgeLogs(direction: DirectionId, logs: readonly ChainLog[]): ParsedBridgeLog[] {
  const directionConfig = DIRECTIONS[direction];
  const iface = ifaceFor(direction);
  const parsed: ParsedBridgeLog[] = [];
  for (const log of logs) {
    if (log.removed) continue;
    if (log.address.toLowerCase() !== directionConfig.sourceContract.toLowerCase()) continue;
    let decoded: ReturnType<typeof iface.parseLog>;
    try {
      decoded = iface.parseLog({ topics: [...log.topics], data: log.data });
    } catch {
      continue;
    }
    if (!decoded || decoded.name !== directionConfig.sourceEvent) continue;
    parsed.push({
      logIndex: log.index,
      sender: String(decoded.args[0]),
      recipient: String(decoded.args[1]),
      amount: decoded.args[2] as bigint,
    });
  }
  return parsed;
}

export function mintCalldataHasRef(data: string, ref: string): boolean {
  const normalized = ref.toLowerCase();
  try {
    const parsed = wrappedSkIface.parseTransaction({ data });
    if (parsed?.name === "mint" && parsed.args.length >= 3) {
      return String(parsed.args[2]).toLowerCase() === normalized;
    }
  } catch {
    // Multicall or another wrapper: fall through to an exact 32-byte search.
  }
  const body = normalized.startsWith("0x") ? normalized.slice(2) : normalized;
  return body.length === 64 && data.toLowerCase().includes(body);
}
