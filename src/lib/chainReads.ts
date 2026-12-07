import { AbiCoder, getAddress, zeroPadValue } from "ethers";
import { ADDRESSES } from "../config/addresses.ts";
import { DIRECTIONS, type DirectionId } from "../config/directions.ts";
import type { ChainKey } from "../config/chains.ts";
import {
  TRANSFER_TOPIC,
  UNLOCKED_TOPIC,
  bridgeVaultIface,
  erc20Iface,
  ethVaultIface,
  limitIface,
  privateEthIface,
  wrappedSkIface,
} from "./abi.ts";
import { mintCalldataHasRef, type ChainLog } from "./logs.ts";
import { getBlockNumber, getLogs, getTransaction, withRpc } from "./rpc.ts";

export interface LimitRaw {
  dailyLimit: bigint;
  windowStart: bigint;
  usedInWindow: bigint;
}

export interface TokenMeta {
  name: string;
  symbol: string;
  decimals: number;
}

export interface Transparency {
  readAt: number;
  skOnVault: bigint;
  wskSupply: bigint;
  ethOnVault: bigint;
  pethSupply: bigint;
  vaultSkToken: string;
  tokens: { wsk: TokenMeta; peth: TokenMeta };
  limits: Record<DirectionId, LimitRaw>;
  roles: {
    bridgeUnlocker: string;
    ethUnlocker: string;
    wskMinter: string;
    pethMinter: string;
  };
}

export interface BalanceBook {
  sk: bigint;
  allowance: bigint;
  pls: bigint;
  wsk: bigint;
  eth: bigint;
  peth: bigint;
}

async function call(chain: ChainKey, to: string, data: string): Promise<string> {
  return withRpc(chain, (provider) => provider.call({ to, data }));
}

async function readUint(chain: ChainKey, to: string, data: string): Promise<bigint> {
  const raw = await call(chain, to, data);
  return BigInt(raw);
}

export async function readLimit(chain: ChainKey, contract: string): Promise<LimitRaw> {
  const [dailyLimit, windowStart, usedInWindow] = await Promise.all([
    readUint(chain, contract, limitIface.encodeFunctionData("dailyLimit")),
    readUint(chain, contract, limitIface.encodeFunctionData("windowStart")),
    readUint(chain, contract, limitIface.encodeFunctionData("usedInWindow")),
  ]);
  return { dailyLimit, windowStart, usedInWindow };
}

export async function readUsedRef(chain: ChainKey, contract: string, ref: string): Promise<boolean> {
  const data = limitIface.encodeFunctionData("usedRef", [ref]);
  const raw = await call(chain, contract, data);
  const [used] = limitIface.decodeFunctionResult("usedRef", raw);
  return Boolean(used);
}

async function readTokenMeta(chain: ChainKey, token: string, iface: typeof wrappedSkIface): Promise<TokenMeta> {
  const [nameRaw, symbolRaw, decimalsRaw] = await Promise.all([
    call(chain, token, iface.encodeFunctionData("name")),
    call(chain, token, iface.encodeFunctionData("symbol")),
    call(chain, token, iface.encodeFunctionData("decimals")),
  ]);
  const [name] = iface.decodeFunctionResult("name", nameRaw);
  const [symbol] = iface.decodeFunctionResult("symbol", symbolRaw);
  const [decimals] = iface.decodeFunctionResult("decimals", decimalsRaw);
  return { name: String(name), symbol: String(symbol), decimals: Number(decimals) };
}

async function readAddress(chain: ChainKey, to: string, data: string): Promise<string> {
  const raw = await call(chain, to, data);
  const [value] = AbiCoder.defaultAbiCoder().decode(["address"], raw);
  return getAddress(String(value));
}

export async function readTransparency(): Promise<Transparency> {
  const [
    skOnVault,
    wskSupply,
    ethOnVault,
    pethSupply,
    vaultSkToken,
    wsk,
    peth,
    skToWsk,
    wskToSk,
    ethToPeth,
    pethToEth,
    bridgeUnlocker,
    ethUnlocker,
    wskMinter,
    pethMinter,
  ] = await Promise.all([
    readUint(
      "pulsechain",
      ADDRESSES.pulsechain.sk,
      erc20Iface.encodeFunctionData("balanceOf", [ADDRESSES.pulsechain.bridgeVault]),
    ),
    readUint("base", ADDRESSES.base.wrappedSk, wrappedSkIface.encodeFunctionData("totalSupply")),
    withRpc("base", (provider) => provider.getBalance(ADDRESSES.base.ethVault)),
    readUint("pulsechain", ADDRESSES.pulsechain.privateEth, privateEthIface.encodeFunctionData("totalSupply")),
    readAddress("pulsechain", ADDRESSES.pulsechain.bridgeVault, bridgeVaultIface.encodeFunctionData("SK")),
    readTokenMeta("base", ADDRESSES.base.wrappedSk, wrappedSkIface),
    readTokenMeta("pulsechain", ADDRESSES.pulsechain.privateEth, privateEthIface),
    readLimit("base", ADDRESSES.base.wrappedSk),
    readLimit("pulsechain", ADDRESSES.pulsechain.bridgeVault),
    readLimit("pulsechain", ADDRESSES.pulsechain.privateEth),
    readLimit("base", ADDRESSES.base.ethVault),
    readAddress("pulsechain", ADDRESSES.pulsechain.bridgeVault, bridgeVaultIface.encodeFunctionData("unlocker")),
    readAddress("base", ADDRESSES.base.ethVault, ethVaultIface.encodeFunctionData("unlocker")),
    readAddress("base", ADDRESSES.base.wrappedSk, wrappedSkIface.encodeFunctionData("minter")),
    readAddress("pulsechain", ADDRESSES.pulsechain.privateEth, privateEthIface.encodeFunctionData("minter")),
  ]);

  return {
    readAt: Math.floor(Date.now() / 1000),
    skOnVault,
    wskSupply,
    ethOnVault,
    pethSupply,
    vaultSkToken,
    tokens: { wsk, peth },
    limits: {
      "sk-to-wsk": skToWsk,
      "wsk-to-sk": wskToSk,
      "eth-to-peth": ethToPeth,
      "peth-to-eth": pethToEth,
    },
    roles: { bridgeUnlocker, ethUnlocker, wskMinter, pethMinter },
  };
}

export async function readBalances(account: string): Promise<BalanceBook> {
  const who = getAddress(account);
  const [sk, allowance, pls, wsk, eth, peth] = await Promise.all([
    readUint("pulsechain", ADDRESSES.pulsechain.sk, erc20Iface.encodeFunctionData("balanceOf", [who])),
    readUint(
      "pulsechain",
      ADDRESSES.pulsechain.sk,
      erc20Iface.encodeFunctionData("allowance", [who, ADDRESSES.pulsechain.bridgeVault]),
    ),
    withRpc("pulsechain", (provider) => provider.getBalance(who)),
    readUint("base", ADDRESSES.base.wrappedSk, wrappedSkIface.encodeFunctionData("balanceOf", [who])),
    withRpc("base", (provider) => provider.getBalance(who)),
    readUint("pulsechain", ADDRESSES.pulsechain.privateEth, privateEthIface.encodeFunctionData("balanceOf", [who])),
  ]);
  return { sk, allowance, pls, wsk, eth, peth };
}

export async function readUsedRefForDirection(direction: DirectionId, ref: string): Promise<boolean> {
  const config = DIRECTIONS[direction];
  return readUsedRef(config.limitChain, config.limitContract, ref);
}

export async function findDestinationTx(input: {
  direction: DirectionId;
  ref: string;
  recipient: string;
}): Promise<string | null> {
  const config = DIRECTIONS[input.direction];
  const head = await getBlockNumber(config.destination);
  const span = config.destination === "base" ? 80_000 : 20_000;
  const chunk = 2_000;
  const earliest = Math.max(0, head - span);

  const zeroAddressTopic = zeroPadValue("0x0000000000000000000000000000000000000000", 32);
  const recipientTopic = zeroPadValue(getAddress(input.recipient), 32);

  for (let end = head; end >= earliest; end -= chunk) {
    const start = Math.max(earliest, end - chunk + 1);
    try {
      if (config.completion === "unlock") {
        const logs = await getLogs(config.destination, {
          address: config.destContract,
          topics: [UNLOCKED_TOPIC, null, input.ref],
          fromBlock: start,
          toBlock: end,
        });
        const found = logs.find((log) => !log.removed);
        if (found) return found.transactionHash;
      } else {
        const logs = await getLogs(config.destination, {
          address: config.destContract,
          topics: [TRANSFER_TOPIC, zeroAddressTopic, recipientTopic],
          fromBlock: start,
          toBlock: end,
        });
        for (const log of logs) {
          if (log.removed) continue;
          const tx = await getTransaction(config.destination, log.transactionHash);
          if (!tx) continue;
          if (tx.to && tx.to.toLowerCase() !== config.destContract.toLowerCase()) continue;
          if (mintCalldataHasRef(tx.data, input.ref)) return tx.hash;
        }
      }
    } catch {
      // A single window or RPC can fail; keep walking backward.
    }
    if (start === earliest) break;
  }
  return null;
}

export function receiptLogs(
  logs: readonly { address: string; topics: readonly string[]; data: string; index: number; removed?: boolean }[],
): ChainLog[] {
  return logs.map((log) => ({
    address: log.address,
    topics: log.topics,
    data: log.data,
    index: log.index,
    removed: log.removed,
  }));
}
