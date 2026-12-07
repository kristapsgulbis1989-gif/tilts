import { getAddress } from "ethers";

/**
 * The only place contract, token, and relayer addresses are configured.
 * Same hex on PulseChain and Base is a different contract. Do not merge them.
 */
function addr(value: string): string {
  const checksummed = getAddress(value);
  if (checksummed !== value) {
    throw new Error(`Address config is not checksummed: ${value}`);
  }
  return checksummed;
}

export const ADDRESSES = {
  relayer: addr("0x7b9eaA842B8401DFCF5b0f5A9e5dd2FdEa29e94A"),
  pulsechain: {
    sk: addr("0x7100F675C3F28766Ac05AB4c8C58EB9F676f5C44"),
    bridgeVault: addr("0xfEE974906D265987B3B5d02f13E704f4ea540927"),
    privateEth: addr("0xC5dC69C96B3D0CC8a827C3F2025CacED894c3b8E"),
  },
  base: {
    wrappedSk: addr("0xC5dC69C96B3D0CC8a827C3F2025CacED894c3b8E"),
    ethVault: addr("0xfEE974906D265987B3B5d02f13E704f4ea540927"),
  },
} as const;

/** Addresses that must never be used as a bridge recipient. */
export function blockedRecipients(extra: readonly string[] = []): string[] {
  const all = [
    ADDRESSES.relayer,
    ADDRESSES.pulsechain.sk,
    ADDRESSES.pulsechain.bridgeVault,
    ADDRESSES.pulsechain.privateEth,
    ADDRESSES.base.wrappedSk,
    ADDRESSES.base.ethVault,
    ...extra,
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of all) {
    const key = getAddress(value).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(getAddress(value));
  }
  return out;
}
