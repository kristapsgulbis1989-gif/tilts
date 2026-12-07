export const WINDOW_SECONDS = 86_400n;

export interface CapacityInput {
  dailyLimit: bigint;
  windowStart: bigint;
  usedInWindow: bigint;
  now: bigint;
}

export interface Capacity {
  dailyLimit: bigint;
  used: bigint;
  remaining: bigint;
  windowOpen: boolean;
  /** Unix seconds when the open window ends. Null when no window is open. */
  resetsAt: bigint | null;
  limitUnset: boolean;
}

/**
 * Mirrors `_consumeLimit`: a window is open only after the relayer has acted
 * and 24h have not yet passed. An expired or unused window has the full cap left.
 */
export function capacityState(input: CapacityInput): Capacity {
  const { dailyLimit, windowStart, usedInWindow, now } = input;
  if (dailyLimit === 0n) {
    return {
      dailyLimit,
      used: 0n,
      remaining: 0n,
      windowOpen: false,
      resetsAt: null,
      limitUnset: true,
    };
  }
  const windowOpen = windowStart !== 0n && now < windowStart + WINDOW_SECONDS;
  if (!windowOpen) {
    return {
      dailyLimit,
      used: 0n,
      remaining: dailyLimit,
      windowOpen: false,
      resetsAt: null,
      limitUnset: false,
    };
  }
  const used = usedInWindow > dailyLimit ? dailyLimit : usedInWindow < 0n ? 0n : usedInWindow;
  return {
    dailyLimit,
    used,
    remaining: dailyLimit - used,
    windowOpen: true,
    resetsAt: windowStart + WINDOW_SECONDS,
    limitUnset: false,
  };
}

export type CapacityWarning =
  | { kind: "none" }
  | { kind: "unset" }
  | { kind: "exceeds-daily" }
  | { kind: "exceeds-remaining"; resetsAt: bigint };

export function capacityWarning(amount: bigint, cap: Capacity): CapacityWarning {
  if (amount <= 0n) return { kind: "none" };
  if (cap.limitUnset) return { kind: "unset" };
  if (amount > cap.dailyLimit) return { kind: "exceeds-daily" };
  if (amount > cap.remaining) {
    return { kind: "exceeds-remaining", resetsAt: cap.resetsAt ?? 0n };
  }
  return { kind: "none" };
}
