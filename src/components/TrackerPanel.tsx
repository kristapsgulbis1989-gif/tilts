import { useState, type ReactNode } from "react";
import { CHAINS } from "../config/chains.ts";
import { DIRECTIONS } from "../config/directions.ts";
import { txUrl } from "../config/chains.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { formatAmount } from "../lib/format.ts";
import type { StoredTransfer } from "../lib/tracker.ts";
import { Badge } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardContent } from "./ui/card.tsx";
import { Input } from "./ui/input.tsx";
import { Label } from "./ui/label.tsx";

interface TrackerPanelProps {
  items: readonly StoredTransfer[];
  onDismiss: (id: string) => void;
  onSearchAgain: (id: string) => void;
  onTrack: (hash: string) => Promise<"ok" | "invalid" | "missing">;
}

export function TrackerPanel({ items, onDismiss, onSearchAgain, onTrack }: TrackerPanelProps) {
  const { t } = useI18n();
  const [hash, setHash] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function track() {
    setBusy(true);
    setError(null);
    try {
      const result = await onTrack(hash);
      if (result === "invalid") setError(t.trackInvalid);
      else if (result === "missing") setError(t.trackMissing);
      else setHash("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="text-base shadow-none">
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-heading text-2xl">{t.trackerTitle}</h2>
          <p className="text-xs text-muted-foreground">{t.savedLocally}</p>
        </div>
        {items.length === 0 ? <p className="text-sm text-muted-foreground">{t.emptyTracker}</p> : null}
        <div className="flex flex-col gap-3">
          {items.map((item) => (
            <TransferCard key={item.id} item={item} onDismiss={onDismiss} onSearchAgain={onSearchAgain} />
          ))}
        </div>
        <form
          className="flex flex-col gap-2 border-t pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void track();
          }}
        >
          <Label htmlFor="track-hash">{t.trackLabel}</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="track-hash"
              className="h-11 font-mono text-base"
              placeholder={t.trackPlaceholder}
              spellCheck={false}
              autoComplete="off"
              value={hash}
              onChange={(event) => setHash(event.target.value)}
            />
            <Button type="submit" variant="outline" className="h-11 sm:w-auto" disabled={busy || hash.trim() === ""}>
              {busy ? t.tracking : t.track}
            </Button>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </form>
      </CardContent>
    </Card>
  );
}

function TransferCard({
  item,
  onDismiss,
  onSearchAgain,
}: {
  item: StoredTransfer;
  onDismiss: (id: string) => void;
  onSearchAgain: (id: string) => void;
}) {
  const { t, lang } = useI18n();
  const config = DIRECTIONS[item.direction];
  const required = CHAINS[config.source].confirmations;
  const sourceHref = txUrl(config.source, item.sourceTxHash);
  const destHref = item.destTxHash ? txUrl(config.destination, item.destTxHash) : null;
  const confDone = item.confirmations >= required && item.status !== "pending" && item.status !== "reverted";
  const shownConf = item.status === "pending" ? 0 : Math.min(item.confirmations, required);
  const failed = item.status === "reverted" || item.status === "missing-event";

  const statusLabel =
    item.status === "pending"
      ? t.statusPending
      : item.status === "confirming"
        ? t.statusConfirming
        : item.status === "relayer"
          ? t.statusRelayer
          : item.status === "completed"
            ? t.statusCompleted
            : item.status === "reverted"
              ? t.statusReverted
              : t.statusMissing;

  return (
    <article className="rounded-xl border bg-background px-3 py-3" aria-live="polite">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="font-heading text-xl leading-none">{t.directions[item.direction].title}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatAmount(BigInt(item.amount), lang)} {config.sourceSymbol}
          </p>
        </div>
        <Badge variant={item.status === "completed" ? "default" : "outline"}>{statusLabel}</Badge>
      </div>
      <ol className="space-y-3 border-l border-border pl-4">
        <Step
          state={failed ? "current" : item.status === "pending" ? "current" : "done"}
          title={t.sourceTx}
          detail={
            sourceHref ? (
              <a className="underline underline-offset-2" href={sourceHref} target="_blank" rel="noreferrer">
                {t.view}
              </a>
            ) : (
              "—"
            )
          }
        />
        <Step
          state={failed ? "todo" : confDone ? "done" : item.status === "confirming" || item.status === "pending" ? "current" : "todo"}
          title={t.confirmations}
          detail={
            <span>
              {item.status === "pending" ? t.waitingBlock : `${shownConf} / ${required}`}
              {item.status === "confirming" ? (
                <span
                  className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={required}
                  aria-valuenow={shownConf}
                >
                  <span
                    className="block h-full bg-primary"
                    style={{ width: `${Math.min(100, (shownConf / required) * 100)}%` }}
                  />
                </span>
              ) : null}
            </span>
          }
        />
        <Step
          state={item.status === "completed" ? "done" : item.status === "relayer" ? "current" : "todo"}
          title={t.relayerStep}
          detail={
            item.status === "relayer"
              ? t.relayerWait(required)
              : item.status === "completed"
                ? t.statusCompleted
                : t.relayerPending
          }
        />
        <Step
          state={destHref ? "done" : item.status === "completed" ? "current" : "todo"}
          title={t.destTx}
          detail={
            destHref ? (
              <a className="underline underline-offset-2" href={destHref} target="_blank" rel="noreferrer">
                {t.view}
              </a>
            ) : item.status === "completed" ? (
              <span>
                {t.destMissing}{" "}
                <button type="button" className="underline underline-offset-2" onClick={() => onSearchAgain(item.id)}>
                  {t.searchAgain}
                </button>
              </span>
            ) : (
              "—"
            )
          }
        />
      </ol>
      <div className="mt-3 flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={() => onDismiss(item.id)}>
          {t.dismiss}
        </Button>
      </div>
    </article>
  );
}

function Step({
  state,
  title,
  detail,
}: {
  state: "done" | "current" | "todo";
  title: string;
  detail: ReactNode;
}) {
  const dot =
    state === "done" ? "bg-primary" : state === "current" ? "bg-primary ring-4 ring-primary/20" : "bg-border";
  return (
    <li className="relative">
      <span className={`absolute top-1 -left-[21px] size-2.5 rounded-full ${dot}`} aria-hidden />
      <p className={`text-sm font-medium ${state === "todo" ? "text-muted-foreground" : ""}`}>{title}</p>
      <div className="text-sm text-muted-foreground">{detail}</div>
    </li>
  );
}
