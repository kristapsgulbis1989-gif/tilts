import type { DirectionId } from "../config/directions.ts";
import { capacityState } from "./capacity.ts";
import type { Transparency } from "./chainReads.ts";
import { formatAmount } from "./format.ts";

const LABELS: Record<DirectionId, string> = {
  "sk-to-wsk": "SK → wSK (WrappedSK2 on Base)",
  "wsk-to-sk": "wSK → SK (BridgeVault2 on PulseChain)",
  "eth-to-peth": "ETH → PETH (PrivateETH2 on PulseChain)",
  "peth-to-eth": "PETH → ETH (ETHVault2 on Base)",
};

export function formatTransparency(snap: Transparency): string {
  const lines = [
    `readAt ${new Date(snap.readAt * 1000).toISOString()}`,
    `SK in BridgeVault2: ${formatAmount(snap.skOnVault, "en")}`,
    `wSK totalSupply: ${formatAmount(snap.wskSupply, "en")} (${snap.tokens.wsk.name} / ${snap.tokens.wsk.symbol} / ${snap.tokens.wsk.decimals})`,
    `ETH in ETHVault2: ${formatAmount(snap.ethOnVault, "en")}`,
    `PETH totalSupply: ${formatAmount(snap.pethSupply, "en")} (${snap.tokens.peth.name} / ${snap.tokens.peth.symbol} / ${snap.tokens.peth.decimals})`,
    `BridgeVault2.SK(): ${snap.vaultSkToken}`,
    `unlocker vault/eth: ${snap.roles.bridgeUnlocker} / ${snap.roles.ethUnlocker}`,
    `minter wSK/PETH: ${snap.roles.wskMinter} / ${snap.roles.pethMinter}`,
  ];
  for (const [id, limit] of Object.entries(snap.limits) as [DirectionId, Transparency["limits"][DirectionId]][]) {
    const cap = capacityState({ ...limit, now: BigInt(snap.readAt) });
    lines.push(
      `${LABELS[id]}: limit ${formatAmount(limit.dailyLimit, "en")} used ${formatAmount(cap.used, "en")} remaining ${formatAmount(cap.remaining, "en")} windowStart ${limit.windowStart.toString()} resets ${cap.resetsAt?.toString() ?? "n/a"} unset ${cap.limitUnset}`,
    );
  }
  return lines.join("\n");
}
