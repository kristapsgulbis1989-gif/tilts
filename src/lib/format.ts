import { parseAmount } from "./amount.ts";

export type Lang = "lv" | "en";

export function formatAmount(value: bigint, lang: Lang, maxFraction = 6): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const scale = 10n ** 18n;
  const whole = abs / scale;
  const fraction = abs % scale;
  const full = fraction.toString().padStart(18, "0");
  let digits = full.slice(0, maxFraction);
  if (fraction !== 0n && /^0*$/.test(digits)) {
    const first = full.search(/[1-9]/);
    const take = Math.min(18, Math.max(maxFraction, first + 1));
    digits = full.slice(0, take);
  }
  digits = digits.replace(/0+$/, "");
  const grouped = groupInteger(whole.toString(), lang);
  const decimal = lang === "lv" ? "," : ".";
  const body = digits ? `${grouped}${decimal}${digits}` : grouped;
  return negative ? `−${body}` : body;
}

/** Basis points as a percent: 10 -> "0.1%" or "0,1%". */
export function formatBps(bps: number, lang: Lang): string {
  const abs = Math.abs(Math.trunc(bps));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  if (frac === 0) return `${whole}%`;
  const digits = String(frac).padStart(2, "0").replace(/0+$/, "");
  return `${whole}${lang === "lv" ? "," : "."}${digits}%`;
}

function groupInteger(intStr: string, lang: Lang): string {
  const sep = lang === "lv" ? "\u00a0" : ",";
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

export function formatWhen(unixSeconds: bigint, lang: Lang): string {
  const date = new Date(Number(unixSeconds) * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  const locale = lang === "lv" ? "lv-LV" : "en-GB";
  // Chrome rejects dateStyle/timeStyle together with timeZoneName.
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  }
}

export function shortAddress(address: string): string {
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function formatRatio(vault: bigint, supply: bigint, lang: Lang): string | null {
  if (supply === 0n) return null;
  const scale = 10_000n;
  const scaled = (vault * scale) / supply;
  const whole = scaled / scale;
  let frac = (scaled % scale).toString().padStart(4, "0").replace(/0+$/, "");
  if (!frac && vault % supply !== 0n && scaled === 0n) frac = "0001";
  const decimal = lang === "lv" ? "," : ".";
  return frac ? `${whole.toString()}${decimal}${frac}` : whole.toString();
}

/**
 * Plain decimal for the amount input: no grouping separators.
 * `exact` keeps the full wei value (used when Max equals the spendable balance).
 * Otherwise the display is trimmed to 6 decimal places, unless that would
 * collapse a positive amount to zero.
 */
export function amountToInput(value: bigint, lang: Lang, exact = false): string {
  if (value <= 0n) return "0";
  if (exact) return formatPlainAmount(value, lang, 18);
  const trimmed = formatPlainAmount(value, lang, 6);
  const parsed = parseAmount(trimmed);
  if (!parsed.ok || parsed.value === 0n) return formatPlainAmount(value, lang, 18);
  return trimmed;
}

function formatPlainAmount(value: bigint, lang: Lang, maxFraction: number): string {
  const scale = 10n ** 18n;
  const whole = value / scale;
  const fraction = value % scale;
  const digits = fraction.toString().padStart(18, "0").slice(0, maxFraction).replace(/0+$/, "");
  if (!digits) return whole.toString();
  return `${whole.toString()}${lang === "lv" ? "," : "."}${digits}`;
}
