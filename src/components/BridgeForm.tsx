import { MaxUint256 } from "ethers";
import { useState } from "react";
import { blockedRecipients } from "../config/addresses.ts";
import { CHAINS, type ChainKey } from "../config/chains.ts";
import { DIRECTIONS, DIRECTION_IDS, type DirectionId } from "../config/directions.ts";
import { errorCode, hasInjectedWallet } from "../hooks/useWallet.ts";
import { useFees } from "../hooks/useFees.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { ETH_GAS_RESERVE, maxBridgeAmount, maxSpendable, parseAmount } from "../lib/amount.ts";
import { capacityState, capacityWarning } from "../lib/capacity.ts";
import { FEE_ROUTE_BY_DIRECTION, quoteFee } from "../lib/fees.ts";
import type { BalanceBook, Transparency } from "../lib/chainReads.ts";
import { assertApproveCall, assertBridgeCall, encodeApproveSk, encodeDirection, type TxCall } from "../lib/encode.ts";
import { amountToInput, formatAmount, formatBps, formatWhen } from "../lib/format.ts";
import { validateRecipient } from "../lib/recipient.ts";
import { createPending, type StoredTransfer } from "../lib/tracker.ts";
import { Badge } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardContent } from "./ui/card.tsx";
import { Checkbox } from "./ui/checkbox.tsx";
import { Input } from "./ui/input.tsx";
import { Label } from "./ui/label.tsx";
import { Switch } from "./ui/switch.tsx";

interface BridgeFormProps {
  account: string | null;
  chainId: number | null;
  connecting: boolean;
  balances: BalanceBook | null;
  transparency: Transparency | null;
  onConnect: () => Promise<void>;
  onSwitch: (chain: ChainKey) => Promise<void>;
  onSend: (chainId: number, tx: TxCall, wait: boolean) => Promise<string>;
  onRefresh: () => Promise<void>;
  onSubmitted: (item: StoredTransfer) => void;
}

function spendOf(book: BalanceBook, direction: DirectionId): bigint {
  if (direction === "sk-to-wsk") return book.sk;
  if (direction === "wsk-to-sk") return book.wsk;
  if (direction === "eth-to-peth") return book.eth;
  return book.peth;
}

function destOf(book: BalanceBook, direction: DirectionId): bigint {
  if (direction === "sk-to-wsk") return book.wsk;
  if (direction === "wsk-to-sk") return book.sk;
  if (direction === "eth-to-peth") return book.peth;
  return book.eth;
}

function gasOf(book: BalanceBook, direction: DirectionId): bigint {
  return DIRECTIONS[direction].source === "pulsechain" ? book.pls : book.eth;
}

function explain(err: unknown, rejected: string, failed: string, wrongNetwork: string, noWallet: string): string {
  if (err instanceof Error && err.message === "no-wallet") return noWallet;
  if (err instanceof Error && err.message === "wrong-network") return wrongNetwork;
  const code = errorCode(err);
  if (code === 4001 || code === "ACTION_REJECTED") return rejected;
  const message = err instanceof Error ? err.message : "";
  if (/user rejected|user denied/i.test(message)) return rejected;
  const reason = message.match(/reason="([^"]+)"/)?.[1] ?? message.match(/execution reverted: "?([^"\n]+)"?/i)?.[1];
  if (reason && reason.length < 120) return `${failed} ${reason.trim()}`;
  return failed;
}

export function BridgeForm({
  account,
  chainId,
  connecting,
  balances,
  transparency,
  onConnect,
  onSwitch,
  onSend,
  onRefresh,
  onSubmitted,
}: BridgeFormProps) {
  const { t, lang } = useI18n();
  const fees = useFees();
  const [direction, setDirection] = useState<DirectionId>("sk-to-wsk");
  const [amountInput, setAmountInput] = useState("");
  const [otherRecipient, setOtherRecipient] = useState(false);
  const [recipientInput, setRecipientInput] = useState("");
  const [unlimited, setUnlimited] = useState(false);
  const [ack, setAck] = useState(false);
  const [phase, setPhase] = useState<"idle" | "switch" | "approve" | "bridge">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<"error" | "info">("info");
  const [approvedAmount, setApprovedAmount] = useState<bigint | null>(null);

  const config = DIRECTIONS[direction];
  const sourceChain = CHAINS[config.source];
  const parsed = parseAmount(amountInput);
  const onSource = chainId === sourceChain.chainId;

  const blocked = blockedRecipients(transparency ? Object.values(transparency.roles) : []);
  const recipientRaw = otherRecipient ? recipientInput : (account ?? "");
  const recipient = validateRecipient(recipientRaw, blocked);

  const limit = transparency?.limits[direction];
  const cap =
    limit && transparency
      ? capacityState({ ...limit, now: BigInt(transparency.readAt) })
      : null;
  const routeFee = fees.routes[FEE_ROUTE_BY_DIRECTION[direction]];
  const quoted = parsed.ok ? quoteFee(parsed.value, routeFee, account, fees.exemptSenders) : null;
  const warning = quoted && cap ? capacityWarning(quoted.payout, cap) : { kind: "none" as const };

  const balance = balances ? spendOf(balances, direction) : null;
  const gas = balances ? gasOf(balances, direction) : null;
  const destinationBalance = balances ? destOf(balances, direction) : null;

  let amountProblem: string | null = null;
  if (amountInput.trim()) {
    if (!parsed.ok) {
      amountProblem =
        parsed.reason === "decimals" ? t.tooManyDecimals : parsed.reason === "zero" ? t.amountZero : t.amountInvalid;
    } else if (balance !== null && parsed.value > balance) {
      amountProblem = t.overBalance;
    } else if (
      parsed.ok &&
      balance !== null &&
      config.spendKind === "native" &&
      balance - parsed.value < ETH_GAS_RESERVE
    ) {
      amountProblem = t.gasReserve;
    } else if (quoted?.belowMin) {
      amountProblem = t.belowMin(formatAmount(quoted.minAmount, lang), config.sourceSymbol);
    } else if (quoted && !quoted.exempt && quoted.payout <= 0n) {
      amountProblem = t.amountZero;
    }
  }

  let recipientProblem: string | null = null;
  if (otherRecipient ? recipientInput.trim() : account) {
    if (!recipient.ok && recipient.reason !== "empty") {
      recipientProblem =
        recipient.reason === "checksum"
          ? t.recipientChecksum
          : recipient.reason === "zero"
            ? t.recipientZero
            : recipient.reason === "blocked"
              ? t.recipientBlocked
              : t.recipientInvalid;
    }
  } else if (otherRecipient && recipientInput.trim() === "") {
    recipientProblem = null;
  }

  const gasProblem =
    balances && config.spendKind === "erc20" && gas === 0n ? t.noGas(sourceChain.nativeSymbol) : null;

  const allowanceCovers =
    direction === "sk-to-wsk" &&
    parsed.ok &&
    ((balances && (unlimited ? balances.allowance >= MaxUint256 : balances.allowance >= parsed.value)) ||
      (approvedAmount !== null && (unlimited ? approvedAmount >= MaxUint256 : approvedAmount >= parsed.value)));

  const needsApproval = direction === "sk-to-wsk" && parsed.ok && balances !== null && !allowanceCovers;
  const needsAck = warning.kind !== "none";
  const ready =
    parsed.ok &&
    recipient.ok &&
    !amountProblem &&
    !gasProblem &&
    balances !== null &&
    (!needsAck || ack);

  async function onAction() {
    setMessage(null);
    if (!account) {
      if (!hasInjectedWallet()) {
        setTone("error");
        setMessage(t.noWallet);
        return;
      }
      setPhase("switch");
      try {
        await onConnect();
      } catch (err) {
        setTone("error");
        setMessage(explain(err, t.rejected, t.failed, t.wrongNetwork, t.noWallet));
      } finally {
        setPhase("idle");
      }
      return;
    }
    if (!onSource) {
      setPhase("switch");
      try {
        await onSwitch(config.source);
      } catch (err) {
        setTone("error");
        setMessage(explain(err, t.rejected, t.failed, t.wrongNetwork, t.noWallet));
      } finally {
        setPhase("idle");
      }
      return;
    }
    if (!parsed.ok || !recipient.ok || !ready) return;
    try {
      if (needsApproval) {
        setPhase("approve");
        const approval = encodeApproveSk(parsed.value, unlimited);
        assertApproveCall(approval);
        await onSend(CHAINS.pulsechain.chainId, approval, true);
        setApprovedAmount(unlimited ? MaxUint256 : parsed.value);
        await onRefresh();
        setTone("info");
        setMessage(t.approved);
        return;
      }
      setPhase("bridge");
      const call = encodeDirection(direction, recipient.address, parsed.value);
      assertBridgeCall(direction, call, parsed.value);
      const hash = await onSend(sourceChain.chainId, call, false);
      onSubmitted(
        createPending({
          direction,
          sourceTxHash: hash,
          amount: parsed.value,
          recipient: recipient.address,
          sender: account,
        }),
      );
      setAmountInput("");
      setTone("info");
      setMessage(t.submitted);
      void onRefresh();
    } catch (err) {
      setTone("error");
      setMessage(explain(err, t.rejected, t.failed, t.wrongNetwork, t.noWallet));
    } finally {
      setPhase("idle");
    }
  }

  let buttonLabel = t.connect;
  if (connecting || phase === "switch") buttonLabel = account ? t.switching : t.connecting;
  else if (!account) buttonLabel = t.connect;
  else if (!onSource) buttonLabel = t.switchTo(sourceChain.name);
  else if (phase === "approve") buttonLabel = t.approving;
  else if (phase === "bridge") buttonLabel = t.bridging;
  else if (needsApproval) buttonLabel = t.approve;
  else buttonLabel = t.actions[direction];

  const buttonDisabled =
    phase !== "idle" ||
    connecting ||
    (account !== null && onSource && (!ready || phase !== "idle"));

  return (
    <Card className="text-base shadow-none">
      <CardContent className="flex flex-col gap-5">
        <div>
          <p className="mb-2 text-sm font-medium">{t.direction}</p>
          <div className="grid grid-cols-2 gap-2">
            {DIRECTION_IDS.map((id) => {
              const selected = id === direction;
              const item = DIRECTIONS[id];
              return (
                <Button
                  key={id}
                  type="button"
                  variant={selected ? "default" : "outline"}
                  aria-pressed={selected}
                  className="h-auto w-full flex-col items-start gap-1 px-3 py-3 text-left whitespace-normal"
                  onClick={() => {
                    if (id !== direction) {
                      setDirection(id);
                      setAmountInput("");
                    }
                    setAck(false);
                    setMessage(null);
                    setApprovedAmount(null);
                  }}
                >
                  <span className="font-heading text-lg leading-none">{t.directions[id].title}</span>
                  <span className={`text-xs font-normal ${selected ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
                    {CHAINS[item.source].name} → {CHAINS[item.destination].name}
                  </span>
                </Button>
              );
            })}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{t.directions[direction].detail}</p>
        </div>

        <div>
          <div className="mb-2 flex items-end justify-between gap-3">
            <Label htmlFor="amount">{t.amount}</Label>
            <p className="text-xs text-muted-foreground">
              {t.balance}{" "}
              <span className="font-medium text-foreground">
                {balance === null ? "…" : formatAmount(balance, lang)} {config.sourceSymbol}
              </span>
            </p>
          </div>
          <div className="relative">
            <Input
              id="amount"
              className="amount-input pr-28"
              inputMode="decimal"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={lang === "lv" ? "0,0" : "0.0"}
              value={amountInput}
              aria-invalid={Boolean(amountProblem)}
              onChange={(event) => {
                setAmountInput(event.target.value);
                setAck(false);
                setMessage(null);
              }}
            />
            <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={balance === null}
                onClick={() => {
                  if (balance === null) return;
                  const filled = maxBridgeAmount(config.spendKind, balance, cap);
                  const exact = filled === maxSpendable(config.spendKind, balance);
                  setAmountInput(amountToInput(filled, lang, exact));
                  setAck(false);
                  setMessage(null);
                }}
              >
                {t.max}
              </Button>
              <span className="pr-1 text-sm font-medium">{config.sourceSymbol}</span>
            </div>
          </div>
          {amountProblem ? <p className="mt-2 text-sm text-destructive">{amountProblem}</p> : null}
          <p className="mt-2 text-xs text-muted-foreground">
            {t.forGas(gas === null ? "…" : formatAmount(gas, lang), sourceChain.nativeSymbol)}
            {" · "}
            {t.youHaveOn(
              CHAINS[config.destination].name,
              destinationBalance === null ? "…" : formatAmount(destinationBalance, lang),
              config.destSymbol,
            )}
          </p>
          {quoted ? (
            <p className="mt-1 text-sm">
              {quoted.exempt
                ? t.feeExemptLine(formatAmount(quoted.payout, lang), config.destSymbol)
                : routeFee.pctBps === 0
                  ? t.feeFixedLine(
                      formatAmount(quoted.fixed, lang),
                      config.sourceSymbol,
                      formatAmount(quoted.payout, lang),
                      config.destSymbol,
                    )
                  : t.feePercentLine(
                      formatAmount(quoted.fixed, lang),
                      formatBps(routeFee.pctBps, lang),
                      formatAmount(quoted.total, lang),
                      config.sourceSymbol,
                      formatAmount(quoted.payout, lang),
                      config.destSymbol,
                    )}
            </p>
          ) : null}
          {gasProblem ? <p className="mt-2 text-sm text-destructive">{gasProblem}</p> : null}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <Label htmlFor="other-recipient">{t.recipient}</Label>
            <div className="flex items-center gap-2">
              <Label htmlFor="other-recipient" className="text-sm font-normal text-muted-foreground">
                {t.differentRecipient}
              </Label>
              <Switch id="other-recipient" checked={otherRecipient} onCheckedChange={(checked) => {
                setOtherRecipient(checked);
                setAck(false);
                setMessage(null);
              }} />
            </div>
          </div>
          {otherRecipient ? (
            <Input
              id="recipient"
              className="h-11 font-mono text-base"
              autoComplete="off"
              spellCheck={false}
              placeholder="0x…"
              value={recipientInput}
              aria-invalid={Boolean(recipientProblem)}
              onChange={(event) => {
                setRecipientInput(event.target.value);
                setMessage(null);
              }}
            />
          ) : (
            <p className="rounded-lg border bg-muted/50 px-3 py-3 font-mono text-sm break-all">
              {account ?? "—"}
            </p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            {otherRecipient ? t.recipientOn : account ? t.recipientOff : t.connectForRecipient}
          </p>
          {recipientProblem ? <p className="mt-2 text-sm text-destructive">{recipientProblem}</p> : null}
        </div>

        {direction === "sk-to-wsk" ? (
          <div className="rounded-lg border px-3 py-3">
            <div className="mb-3 flex items-center gap-2 text-sm">
              <Badge variant={needsApproval ? "outline" : "secondary"}>{t.stepApprove}</Badge>
              <span className="text-muted-foreground">→</span>
              <Badge variant="outline">{t.stepBridge}</Badge>
              <span className="ml-auto text-xs text-muted-foreground">
                {t.allowance}{" "}
                {balances ? formatAmount(balances.allowance, lang) : "…"} SK
              </span>
            </div>
            <div className="flex items-start gap-3">
              <Checkbox
                id="unlimited"
                checked={unlimited}
                onCheckedChange={(checked) => setUnlimited(checked)}
              />
              <div>
                <Label htmlFor="unlimited">{t.approveMore}</Label>
                <p className="mt-1 text-xs text-muted-foreground">{t.approveMoreHint}</p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="rounded-lg border px-3 py-3">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <p className="text-sm font-medium">{t.capacityTitle}</p>
            <p className="text-xs text-muted-foreground">{config.destSymbol}</p>
          </div>
          {cap ? (
            <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">{t.dailyLimit}</dt>
                <dd className="font-medium">{formatAmount(cap.dailyLimit, lang, cap.dailyLimit > 10n ** 18n ? 2 : 6)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t.used}</dt>
                <dd className="font-medium">{formatAmount(cap.used, lang, 4)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t.remaining}</dt>
                <dd className="font-medium">{formatAmount(cap.remaining, lang, cap.remaining > 10n ** 18n ? 2 : 6)}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{t.loading}</p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            {t.capacityShared}{" "}
            {cap?.windowOpen && cap.resetsAt ? t.windowResets(formatWhen(cap.resetsAt, lang)) : cap ? t.windowIdle : null}
          </p>
          {warning.kind !== "none" && cap ? (
            <div className="mt-3 rounded-lg bg-[oklch(0.96_0.03_85)] px-3 py-3 text-sm text-[oklch(0.35_0.05_55)]">
              <p>
                {warning.kind === "unset"
                  ? t.warnUnset
                  : warning.kind === "exceeds-daily"
                    ? t.warnDaily(formatAmount(cap.dailyLimit, lang), config.destSymbol)
                    : t.warnRemaining(
                        formatAmount(cap.remaining, lang),
                        config.destSymbol,
                        formatWhen(warning.resetsAt, lang),
                      )}
              </p>
              <div className="mt-3 flex items-start gap-3">
                <Checkbox id="capacity-ack" checked={ack} onCheckedChange={(checked) => setAck(checked)} />
                <Label htmlFor="capacity-ack" className="font-normal">
                  {t.capacityAck}
                </Label>
              </div>
            </div>
          ) : null}
        </div>

        <Button
          type="button"
          className="h-12 w-full text-base"
          disabled={buttonDisabled}
          onClick={() => void onAction()}
        >
          {buttonLabel}
        </Button>
        {account && onSource && balances === null ? <p className="text-sm text-muted-foreground">{t.balanceUnknown}</p> : null}
        {message ? (
          <p className={`text-sm ${tone === "error" ? "text-destructive" : "text-muted-foreground"}`} role="status">
            {message}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">{t.feeNote}</p>
      </CardContent>
    </Card>
  );
}
