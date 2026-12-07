import { FetchRequest, JsonRpcProvider, Network, type TransactionReceipt, type TransactionResponse } from "ethers";
import { CHAINS, type ChainKey } from "../config/chains.ts";

const providers = new Map<string, JsonRpcProvider>();
const preferred = new Map<ChainKey, number>();

function providerFor(chain: ChainKey, index: number): JsonRpcProvider {
  const url = CHAINS[chain].rpcs[index];
  if (!url) throw new Error(`No RPC configured for ${chain}`);
  const key = `${chain}:${index}`;
  const cached = providers.get(key);
  if (cached) return cached;
  const network = Network.from(CHAINS[chain].chainId);
  const request = new FetchRequest(url);
  request.timeout = 12_000;
  if (typeof window === "undefined") {
    request.setHeader("user-agent", "tilts-bridge/1.0");
  }
  const provider = new JsonRpcProvider(request, network, {
    staticNetwork: true,
    batchMaxCount: 1,
  });
  providers.set(key, provider);
  return provider;
}

function order(chain: ChainKey): number[] {
  const count = CHAINS[chain].rpcs.length;
  const first = preferred.get(chain) ?? 0;
  const indexes: number[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    indexes.push((first + offset) % count);
  }
  return indexes;
}

export async function withRpc<T>(chain: ChainKey, fn: (provider: JsonRpcProvider) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const index of order(chain)) {
    try {
      const result = await fn(providerFor(chain, index));
      preferred.set(chain, index);
      return result;
    } catch (err) {
      last = err;
    }
  }
  throw last instanceof Error ? last : new Error(`RPC failed for ${chain}`);
}

export function getReceipt(chain: ChainKey, hash: string): Promise<TransactionReceipt | null> {
  return withRpc(chain, (provider) => provider.getTransactionReceipt(hash));
}

export function getTransaction(chain: ChainKey, hash: string): Promise<TransactionResponse | null> {
  return withRpc(chain, (provider) => provider.getTransaction(hash));
}

export function getBlockNumber(chain: ChainKey): Promise<number> {
  return withRpc(chain, (provider) => provider.getBlockNumber());
}

export interface LogQuery {
  address: string;
  topics: (string | null)[];
  fromBlock: number;
  toBlock: number;
}

export function getLogs(chain: ChainKey, query: LogQuery) {
  return withRpc(chain, (provider) => provider.getLogs(query));
}
