import { useCallback, useEffect, useRef, useState } from "react";
import { readBalances, readTransparency, type BalanceBook, type Transparency } from "../lib/chainReads.ts";

export function useChainData(account: string | null) {
  const [transparency, setTransparency] = useState<Transparency | null>(null);
  const [balances, setBalances] = useState<BalanceBook | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);

  const reload = useCallback(async () => {
    const token = ++generation.current;
    let failed = false;
    try {
      const next = await readTransparency();
      if (token !== generation.current) return;
      setTransparency(next);
    } catch {
      failed = true;
    }
    if (token !== generation.current) return;
    if (account) {
      try {
        const book = await readBalances(account);
        if (token !== generation.current) return;
        setBalances(book);
      } catch {
        if (token !== generation.current) return;
        setBalances(null);
        failed = true;
      }
    } else {
      setBalances(null);
    }
    if (token !== generation.current) return;
    setError(failed);
    setLoading(false);
  }, [account]);

  useEffect(() => {
    void reload();
    const id = window.setInterval(() => void reload(), 25_000);
    return () => {
      generation.current += 1;
      window.clearInterval(id);
    };
  }, [reload]);

  return { transparency, balances, error, loading, reload };
}
