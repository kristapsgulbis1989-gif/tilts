import { Component, type ReactNode } from "react";
import { ADDRESSES } from "./config/addresses.ts";
import { BridgeForm } from "./components/BridgeForm.tsx";
import { TrackerPanel } from "./components/TrackerPanel.tsx";
import { TransparencyPanel } from "./components/TransparencyPanel.tsx";
import { useChainData } from "./hooks/useChainData.ts";
import { useTracker } from "./hooks/useTracker.ts";
import { hasInjectedWallet, useWallet } from "./hooks/useWallet.ts";
import { I18nProvider, useI18n } from "./i18n/I18n.tsx";
import { Button } from "./components/ui/button.tsx";
import { shortAddress } from "./lib/format.ts";

class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <p className="mx-auto max-w-lg px-6 py-16 text-sm">
          Lapa apstājās. Pārlādējiet to. Reload the page.
        </p>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <I18nProvider>
        <Shell />
      </I18nProvider>
    </AppErrorBoundary>
  );
}

function Shell() {
  const { t, lang, setLang } = useI18n();
  const wallet = useWallet();
  const chainData = useChainData(wallet.account);
  const tracker = useTracker();
  const injected = hasInjectedWallet();

  return (
    <div className="mx-auto flex min-h-svh w-full max-w-5xl flex-col px-4 py-4 sm:px-6 sm:py-8">
      <header className="sticky top-0 z-20 -mx-4 mb-5 flex flex-wrap items-center justify-between gap-3 border-b bg-background px-4 py-3 sm:-mx-6 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground" aria-hidden>
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M4 12h12M13 7l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div>
            <p className="font-heading text-3xl leading-none italic">{t.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t.tagline}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border p-0.5" role="group" aria-label={t.language}>
            <Button
              type="button"
              size="sm"
              variant={lang === "lv" ? "default" : "ghost"}
              aria-pressed={lang === "lv"}
              onClick={() => setLang("lv")}
            >
              LV
            </Button>
            <Button
              type="button"
              size="sm"
              variant={lang === "en" ? "default" : "ghost"}
              aria-pressed={lang === "en"}
              onClick={() => setLang("en")}
            >
              EN
            </Button>
          </div>
          {wallet.account ? (
            <>
              <span className="rounded-lg border px-3 py-2 text-sm">
                {shortAddress(wallet.account)}
                {wallet.chain ? ` · ${wallet.chain === "pulsechain" ? "Pulse" : "Base"}` : ""}
              </span>
              <Button type="button" variant="ghost" onClick={() => void wallet.disconnect()}>
                {t.disconnect}
              </Button>
            </>
          ) : (
            <Button type="button" onClick={() => void wallet.connect()} disabled={wallet.connecting || !injected}>
              {wallet.connecting ? t.connecting : t.connect}
            </Button>
          )}
        </div>
      </header>

      {!injected ? <p className="mb-4 text-sm text-muted-foreground">{t.noWallet}</p> : null}

      <aside className="mb-5 border-l-4 border-[oklch(0.62_0.11_55)] bg-[oklch(0.97_0.02_90)] px-4 py-3">
        <p className="text-sm font-medium">{t.riskTitle}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t.riskBody}</p>
      </aside>

      <main className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <BridgeForm
          account={wallet.account}
          chainId={wallet.chainId}
          connecting={wallet.connecting}
          balances={chainData.balances}
          transparency={chainData.transparency}
          onConnect={wallet.connect}
          onSwitch={wallet.switchChain}
          onSend={wallet.send}
          onRefresh={chainData.reload}
          onSubmitted={tracker.add}
        />
        <TrackerPanel
          items={tracker.items}
          onDismiss={tracker.dismiss}
          onSearchAgain={tracker.searchAgain}
          onTrack={tracker.trackHash}
        />
      </main>

      <div className="mt-4">
        <TransparencyPanel
          data={chainData.transparency}
          loading={chainData.loading}
          error={chainData.error}
          onRefresh={chainData.reload}
          onAddWsk={() =>
            wallet.watchToken("base", {
              address: ADDRESSES.base.wrappedSk,
              symbol: "wSK",
              decimals: 18,
            })
          }
          onAddPeth={() =>
            wallet.watchToken("pulsechain", {
              address: ADDRESSES.pulsechain.privateEth,
              symbol: "PETH",
              decimals: 18,
            })
          }
        />
      </div>

      <footer className="mt-8 pb-6 text-xs text-muted-foreground">{t.footerNote}</footer>
    </div>
  );
}
