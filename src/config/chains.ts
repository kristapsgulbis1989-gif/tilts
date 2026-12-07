export type ChainKey = "pulsechain" | "base";

export interface ChainConfig {
  key: ChainKey;
  chainId: number;
  hexChainId: string;
  name: string;
  nativeSymbol: string;
  nativeName: string;
  explorer: string;
  /** Confirmations the relayer waits for on this chain when it is the source. */
  confirmations: number;
  rpcs: readonly string[];
  addChainParams: {
    chainId: string;
    chainName: string;
    nativeCurrency: { name: string; symbol: string; decimals: number };
    rpcUrls: string[];
    blockExplorerUrls: string[];
  };
}

export const CHAINS: Record<ChainKey, ChainConfig> = {
  pulsechain: {
    key: "pulsechain",
    chainId: 369,
    hexChainId: "0x171",
    name: "PulseChain",
    nativeSymbol: "PLS",
    nativeName: "Pulse",
    explorer: "https://scan.pulsechain.com",
    confirmations: 12,
    rpcs: [
      "https://rpc.pulsechain.com",
      "https://pulsechain-rpc.publicnode.com",
      "https://pulsechain.publicnode.com",
    ],
    addChainParams: {
      chainId: "0x171",
      chainName: "PulseChain",
      nativeCurrency: { name: "Pulse", symbol: "PLS", decimals: 18 },
      rpcUrls: ["https://rpc.pulsechain.com"],
      blockExplorerUrls: ["https://scan.pulsechain.com"],
    },
  },
  base: {
    key: "base",
    chainId: 8453,
    hexChainId: "0x2105",
    name: "Base",
    nativeSymbol: "ETH",
    nativeName: "Ether",
    explorer: "https://basescan.org",
    confirmations: 10,
    rpcs: [
      "https://base-rpc.publicnode.com",
      "https://base.drpc.org",
      "https://mainnet.base.org",
      "https://base.meowrpc.com",
    ],
    addChainParams: {
      chainId: "0x2105",
      chainName: "Base",
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: ["https://mainnet.base.org"],
      blockExplorerUrls: ["https://basescan.org"],
    },
  },
};

export const CHAIN_KEYS: readonly ChainKey[] = ["pulsechain", "base"];

export function chainKeyFromId(chainId: number | null): ChainKey | null {
  if (chainId === 369) return "pulsechain";
  if (chainId === 8453) return "base";
  return null;
}

export function txUrl(chain: ChainKey, hash: string): string | null {
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return null;
  return `${CHAINS[chain].explorer}/tx/${hash}`;
}

export function addressUrl(chain: ChainKey, address: string): string | null {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  return `${CHAINS[chain].explorer}/address/${address}`;
}
