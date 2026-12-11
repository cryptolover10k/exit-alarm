import { useCallback, useEffect, useMemo, useState } from "react";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { clusterApiUrl } from "@solana/web3.js";
import { BottomNav, type Tab } from "./components/BottomNav";
import { Welcome } from "./screens/Welcome";
import { Holdings } from "./screens/Holdings";
import { Alarms, AlarmDetail } from "./screens/Alarms";
import { Sell } from "./screens/Sell";
import { Replay } from "./screens/Replay";
import { Settings, type Theme } from "./screens/Settings";
import { api } from "./lib/api";

import "@solana/wallet-adapter-react-ui/styles.css";

type Screen =
  | { name: "welcome" }
  | { name: "holdings" }
  | { name: "alarms" }
  | { name: "alarm"; id: string }
  | { name: "sell"; mint: string }
  | { name: "sell-done"; signature: string }
  | { name: "replay" }
  | { name: "settings" };

function readTheme(): Theme {
  const saved = localStorage.getItem("exit-alarm-theme");
  if (saved === "dark" || saved === "light") return saved;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function Shell() {
  const { publicKey, connected } = useWallet();
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [watchAddress, setWatchAddress] = useState<string | null>(() =>
    localStorage.getItem("exit-alarm-watch-address"),
  );
  const [tab, setTab] = useState<Tab>("holdings");
  const [screen, setScreen] = useState<Screen>({ name: "welcome" });

  const wallet = publicKey?.toBase58() ?? watchAddress;
  const readOnly = !connected && watchAddress !== null;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("exit-alarm-theme", theme);
  }, [theme]);

  // Deep link from Telegram: /sell?mint=...&from=alert_<id>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const mint = params.get("mint");
    if (window.location.pathname === "/sell" && mint) {
      setScreen({ name: "sell", mint });
    }
  }, []);

  useEffect(() => {
    if (connected && publicKey) {
      setWatchAddress(null);
      localStorage.removeItem("exit-alarm-watch-address");
      setScreen((s) => (s.name === "welcome" ? { name: "holdings" } : s));
      setTab("holdings");
    }
  }, [connected, publicKey]);

  const handleWatchAddress = useCallback((address: string) => {
    setWatchAddress(address);
    localStorage.setItem("exit-alarm-watch-address", address);
    setScreen({ name: "holdings" });
    setTab("holdings");
  }, []);

  const goTab = useCallback((t: Tab) => {
    setTab(t);
    // Tab names are exactly the tab screen names.
    setScreen({ name: t } as Screen);
  }, []);

  const openAlarmByMint = useCallback(
    async (mint: string) => {
      if (!wallet) return;
      try {
        const r = await api.alerts(wallet);
        const latest = r.alerts.find((a) => a.mint === mint);
        if (latest) setScreen({ name: "alarm", id: latest.id });
        else setScreen({ name: "alarms" });
      } catch {
        setScreen({ name: "alarms" });
      }
    },
    [wallet],
  );

  const unlink = useCallback(async () => {
    if (!wallet) return;
    if (!window.confirm("Unlink Telegram and delete your watched data?")) return;
    await api.unlink(wallet).catch(() => undefined);
    setWatchAddress(null);
    localStorage.removeItem("exit-alarm-watch-address");
    setScreen({ name: "welcome" });
  }, [wallet]);

  const showNav = wallet !== null && screen.name !== "sell" && screen.name !== "alarm";

  return (
    <div className="mx-auto min-h-screen w-full max-w-[480px] bg-bg text-text">
      {screen.name === "welcome" || wallet === null ? (
        <Welcome onWatchAddress={handleWatchAddress} />
      ) : screen.name === "holdings" ? (
        <Holdings
          wallet={wallet}
          readOnly={readOnly}
          onOpenAlarm={openAlarmByMint}
          onSell={(mint) => setScreen({ name: "sell", mint })}
          onLinkTelegram={() => goTab("settings")}
        />
      ) : screen.name === "alarms" ? (
        <Alarms
          wallet={wallet}
          onOpen={(id) => setScreen({ name: "alarm", id })}
          onLinkTelegram={() => goTab("settings")}
        />
      ) : screen.name === "alarm" ? (
        <AlarmDetail
          alertId={screen.id}
          wallet={wallet}
          onBack={() => setScreen({ name: "alarms" })}
          onSell={(mint) => setScreen({ name: "sell", mint })}
        />
      ) : screen.name === "sell" ? (
        <Sell
          mint={screen.mint}
          wallet={wallet}
          onBack={() => setScreen({ name: "holdings" })}
          onDone={(signature) => setScreen({ name: "sell-done", signature })}
        />
      ) : screen.name === "sell-done" ? (
        <div className="px-4 pb-28 pt-16 text-center">
          <h1 className="font-display text-[22px] font-semibold">Sold.</h1>
          <p className="mt-2 text-sm text-text2">Your swap was signed and sent.</p>
          <a
            href={`https://solscan.io/tx/${screen.signature}`}
            target="_blank"
            rel="noreferrer"
            className="mt-4 block truncate font-mono text-xs text-text2 underline"
          >
            https://solscan.io/tx/{screen.signature}
          </a>
          <button
            type="button"
            onClick={() => setScreen({ name: "holdings" })}
            className="mt-6 h-[52px] w-full rounded-[14px] bg-primary font-display text-[16px] font-semibold text-on-primary"
          >
            Back to Holdings
          </button>
        </div>
      ) : screen.name === "replay" ? (
        <Replay />
      ) : (
        <Settings wallet={wallet} theme={theme} onTheme={setTheme} onUnlink={unlink} />
      )}

      {showNav && <BottomNav tab={tab} onTab={goTab} />}
    </div>
  );
}

export default function App() {
  const endpoint = useMemo(
    () => import.meta.env.VITE_SOLANA_RPC_URL ?? clusterApiUrl("mainnet-beta"),
    [],
  );
  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    [],
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <Shell />
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
