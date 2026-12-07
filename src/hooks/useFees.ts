import { useEffect, useState } from "react";
import { FALLBACK_FEES, loadFeeConfig, type FeeConfig } from "../lib/fees.ts";

export function useFees(): FeeConfig {
  const [fees, setFees] = useState<FeeConfig>(FALLBACK_FEES);
  useEffect(() => {
    let live = true;
    void loadFeeConfig().then((next) => {
      if (live) setFees(next);
    });
    return () => {
      live = false;
    };
  }, []);
  return fees;
}
