import { useState } from "react";
import { ADDRESSES } from "../config/addresses.ts";
import { addressUrl } from "../config/chains.ts";
import { DIRECTION_IDS } from "../config/directions.ts";
import { useFees } from "../hooks/useFees.ts";
import { useI18n } from "../i18n/I18n.tsx";
import type { Transparency } from "../lib/chainReads.ts";
import { FEE_ROUTE_BY_DIRECTION } from "../lib/fees.ts";
import { formatAmount, formatBps, formatRatio, formatWhen } from "../lib/format.ts";
import { Button } from "./ui/button.tsx";
import { Card, CardContent } from "./ui/card.tsx";

interface TransparencyPanelProps {
  data: Transparency | null;
  loading: boolean;
  error: boolean;
  onRefresh: () => Promise<void>;
  onAddWsk: () => Promise<void>;
  onAddPeth: () => Promise<void>;
}

export function TransparencyPanel({ data, loading, error, onRefresh, onAddWsk, onAddPeth }: TransparencyPanelProps) {
  const { t, lang } = useI18n();
  const fees = useFees();
  const [note, setNote] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setNote(null);
    try {
      await action();
    } catch {
      setNote(t.rejected);
    }
  }

  return (
    <Card className="text-base shadow-none">
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-heading text-2xl">{t.transparency}</h2>
          <Button type="button" variant="outline" size="sm" onClick={() => void onRefresh()}>
            {loading && !data ? t.loading : t.refresh}
          </Button>
        </div>
        {error ? <p className="text-sm text-muted-foreground">{t.readError}</p> : null}
        <div className="grid gap-3 md:grid-cols-2">
          <BackingRow
            leftLabel={t.skBacking}
            left={data ? `${formatAmount(data.skOnVault, lang)} SK` : "…"}
            rightLabel={t.wskSupply}
            right={data ? `${formatAmount(data.wskSupply, lang)} wSK` : "…"}
            ratio={data ? formatRatio(data.skOnVault, data.wskSupply, lang) : null}
            supply={data?.wskSupply ?? null}
            vault={data?.skOnVault ?? null}
            vaultToken="SK"
          />
          <BackingRow
            leftLabel={t.ethBacking}
            left={data ? `${formatAmount(data.ethOnVault, lang)} ETH` : "…"}
            rightLabel={t.pethSupply}
            right={data ? `${formatAmount(data.pethSupply, lang)} PETH` : "…"}
            ratio={data ? formatRatio(data.ethOnVault, data.pethSupply, lang) : null}
            supply={data?.pethSupply ?? null}
            vault={data?.ethOnVault ?? null}
            vaultToken="ETH"
          />
        </div>
        {data ? (
          <p className="text-xs text-muted-foreground">{formatWhen(BigInt(data.readAt), lang)}</p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" className="h-11" onClick={() => void run(onAddWsk)}>
            {t.addWsk}
          </Button>
          <Button type="button" variant="outline" className="h-11" onClick={() => void run(onAddPeth)}>
            {t.addPeth}
          </Button>
        </div>
        {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
        <div>
          <p className="mb-1 text-sm font-medium">{t.feeTitle}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{t.feeBody}</p>
          <ul className="mt-3 grid gap-2 text-sm">
            {DIRECTION_IDS.map((id) => {
              const route = fees.routes[FEE_ROUTE_BY_DIRECTION[id]];
              const fixed = formatAmount(route.fixed, lang);
              const min = formatAmount(route.minAmount, lang);
              return (
                <li key={id} className="flex flex-col gap-0.5 rounded-lg border px-3 py-2 sm:flex-row sm:items-baseline sm:justify-between">
                  <span>{t.directions[id].title}</span>
                  <span className="text-muted-foreground">
                    {route.pctBps === 0
                      ? t.feeRouteFixed(fixed, route.token, min)
                      : t.feeRoutePercent(fixed, formatBps(route.pctBps, lang), route.token, min)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">{t.addresses}</p>
          <ul className="grid gap-2 text-sm">
            <AddressLine label="SK · PulseChain" href={addressUrl("pulsechain", ADDRESSES.pulsechain.sk)} value={ADDRESSES.pulsechain.sk} />
            <AddressLine label="BridgeVault2 · PulseChain" href={addressUrl("pulsechain", ADDRESSES.pulsechain.bridgeVault)} value={ADDRESSES.pulsechain.bridgeVault} />
            <AddressLine label="PETH · PulseChain" href={addressUrl("pulsechain", ADDRESSES.pulsechain.privateEth)} value={ADDRESSES.pulsechain.privateEth} />
            <AddressLine label="wSK · Base" href={addressUrl("base", ADDRESSES.base.wrappedSk)} value={ADDRESSES.base.wrappedSk} />
            <AddressLine label="ETHVault2 · Base" href={addressUrl("base", ADDRESSES.base.ethVault)} value={ADDRESSES.base.ethVault} />
            <AddressLine label={t.relayer} href={addressUrl("base", ADDRESSES.relayer)} value={ADDRESSES.relayer} />
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">{t.sameAddressNote}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function BackingRow({
  leftLabel,
  left,
  rightLabel,
  right,
  ratio,
  supply,
  vault,
  vaultToken,
}: {
  leftLabel: string;
  left: string;
  rightLabel: string;
  right: string;
  ratio: string | null;
  supply: bigint | null;
  vault: bigint | null;
  vaultToken: string;
}) {
  const { t, lang } = useI18n();
  const short = supply !== null && vault !== null && supply > 0n && vault < supply;
  const fees = supply !== null && vault !== null ? (vault > supply ? vault - supply : 0n) : null;
  return (
    <div className="rounded-xl border px-3 py-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs text-muted-foreground">{leftLabel}</p>
          <p className="mt-1 font-medium">{left}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{rightLabel}</p>
          <p className="mt-1 font-medium">{right}</p>
        </div>
      </div>
      <p className="mt-3 text-sm">
        <span className="text-muted-foreground">{t.ratio} </span>
        {supply === null ? "…" : ratio === null ? t.noSupply : ratio}
        {ratio ? (
          <span className="text-muted-foreground">
            {" "}
            · {short ? t.shortfall : fees !== null && fees > 0n ? t.matchedWithFees : t.matched}
          </span>
        ) : null}
      </p>
      <p className="mt-1 text-sm">
        <span className="text-muted-foreground">{t.accumulatedFees}: </span>
        {fees === null ? "…" : `${formatAmount(fees, lang)} ${vaultToken}`}
      </p>
    </div>
  );
}

function AddressLine({ label, href, value }: { label: string; href: string | null; value: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <li className="flex flex-col gap-1 rounded-lg border px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
      <span>
        <span className="text-muted-foreground">{label}</span>
        {href ? (
          <a className="mt-0.5 block font-mono text-xs break-all underline-offset-2 hover:underline" href={href} target="_blank" rel="noreferrer">
            {value}
          </a>
        ) : (
          <span className="mt-0.5 block font-mono text-xs break-all">{value}</span>
        )}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          });
        }}
      >
        {copied ? t.copied : t.copy}
      </Button>
    </li>
  );
}
