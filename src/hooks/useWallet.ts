import { BrowserProvider, getAddress, type Eip1193Provider } from "ethers";
import { useCallback, useEffect, useState } from "react";
import { CHAINS, chainKeyFromId, type ChainKey } from "../config/chains.ts";
import type { TxCall } from "../lib/encode.ts";

export function hasInjectedWallet(): boolean {
  return typeof window !== "undefined" && Boolean(window.ethereum);
}

export function errorCode(err: unknown): number | string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const value = err as { code?: number | string; data?: { originalError?: { code?: number } } };
  return value.code ?? value.data?.originalError?.code;
}

function provider(): BrowserProvider {
  if (!window.ethereum) throw new Error("no-wallet");
  return new BrowserProvider(window.ethereum as Eip1193Provider);
}

export function useWallet() {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);

  const applyAccount = useCallback((value: unknown) => {
    if (typeof value !== "string" || !value) {
      setAccount(null);
      return;
    }
    try {
      setAccount(getAddress(value));
    } catch {
      setAccount(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!window.ethereum) return;
    try {
      const [accounts, hex] = await Promise.all([
        window.ethereum.request({ method: "eth_accounts" }),
        window.ethereum.request({ method: "eth_chainId" }),
      ]);
      const list = Array.isArray(accounts) ? accounts : [];
      applyAccount(list[0]);
      setChainId(typeof hex === "string" ? Number.parseInt(hex, 16) : null);
    } catch {
      // The wallet can reject a silent read. Leave the last known state.
    }
  }, [applyAccount]);

  useEffect(() => {
    const eth = window.ethereum;
    if (!eth?.on) return;
    const onAccounts = (...args: unknown[]) => {
      const accounts = args[0];
      const list = Array.isArray(accounts) ? accounts : [];
      applyAccount(list[0]);
    };
    const onChain = (...args: unknown[]) => {
      const hex = args[0];
      setChainId(typeof hex === "string" ? Number.parseInt(hex, 16) : null);
    };
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    void refresh();
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [applyAccount, refresh]);

  const connect = useCallback(async () => {
    if (!window.ethereum) throw new Error("no-wallet");
    setConnecting(true);
    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      const list = Array.isArray(accounts) ? accounts : [];
      applyAccount(list[0]);
      await refresh();
    } finally {
      setConnecting(false);
    }
  }, [applyAccount, refresh]);

  const disconnect = useCallback(async () => {
    try {
      await window.ethereum?.request({
        method: "wallet_revokePermissions",
        params: [{ eth_accounts: {} }],
      });
    } catch {
      // Not every wallet supports revoke. Forgetting the account locally is enough.
    }
    setAccount(null);
  }, []);

  const switchChain = useCallback(async (chain: ChainKey) => {
    if (!window.ethereum) throw new Error("no-wallet");
    const info = CHAINS[chain];
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: info.hexChainId }],
      });
    } catch (err) {
      if (errorCode(err) !== 4902) throw err;
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [info.addChainParams],
      });
    }
    await refresh();
  }, [refresh]);

  const send = useCallback(async (expectedChainId: number, tx: TxCall, wait: boolean) => {
    const ethProvider = provider();
    const network = await ethProvider.getNetwork();
    if (Number(network.chainId) !== expectedChainId) throw new Error("wrong-network");
    const signer = await ethProvider.getSigner();
    const response = await signer.sendTransaction({ to: tx.to, data: tx.data, value: tx.value });
    if (wait) await response.wait();
    return response.hash;
  }, []);

  const watchToken = useCallback(
    async (chain: ChainKey, token: { address: string; symbol: string; decimals: number }) => {
      if (!window.ethereum) throw new Error("no-wallet");
      if (chainId !== CHAINS[chain].chainId) await switchChain(chain);
      await window.ethereum.request({
        method: "wallet_watchAsset",
        params: {
          type: "ERC20",
          options: {
            address: token.address,
            symbol: token.symbol,
            decimals: token.decimals,
          },
        },
      });
    },
    [chainId, switchChain],
  );

  return {
    account,
    chainId,
    chain: chainKeyFromId(chainId),
    connecting,
    connect,
    disconnect,
    switchChain,
    send,
    watchToken,
    refresh,
  };
}
