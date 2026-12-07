import { ZeroAddress, getAddress } from "ethers";

export type RecipientResult =
  | { ok: true; address: string }
  | { ok: false; reason: "empty" | "invalid" | "checksum" | "zero" | "blocked" };

/**
 * Accepts lowercase or checksummed EIP-55 addresses.
 * Mixed-case input that fails the checksum is rejected.
 * Zero and any bridge, token, or relayer address are rejected.
 */
export function validateRecipient(input: string, blocked: readonly string[]): RecipientResult {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (!/^0x[0-9a-fA-F]{40}$/.test(trimmed)) return { ok: false, reason: "invalid" };
  let canonical: string;
  try {
    canonical = getAddress(trimmed);
  } catch (err) {
    const message = err instanceof Error ? err.message.toLowerCase() : "";
    if (message.includes("checksum")) return { ok: false, reason: "checksum" };
    return { ok: false, reason: "invalid" };
  }
  if (canonical === ZeroAddress) return { ok: false, reason: "zero" };
  const blockedSet = new Set(blocked.map((value) => getAddress(value).toLowerCase()));
  if (blockedSet.has(canonical.toLowerCase())) return { ok: false, reason: "blocked" };
  return { ok: true, address: canonical };
}
