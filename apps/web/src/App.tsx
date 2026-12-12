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
import { api, type SignedAuth } from "./lib/api";
import { signAction, type AuthAction } from "./lib/auth";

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
  const { publicKey, connected, signMessage } = useWallet();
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

  // Wallet-signed action proof. Returns null for read-only watchers
  // (no key to sign with — they use Telegram commands instead) and for
  // wallets without signMessage. Throws if the user rejects signing.
  const authFor = useCallback(
    async (
      action: AuthAction,
      fields: { mint?: string; hours?: number } = {},
    ): Promise<SignedAuth | null> => {
      if (!connected || !signMessage || !wallet) return null;
      return signAction(signMessage, wallet, action, fields);
    },
    [connected, signMessage, wallet],
  );

  const unlink = useCallback(async () => {
    if (!wallet) return;
    if (readOnly) {
      // No key to sign with: forgetting locally is all the app can do.
      // Server data and the Telegram link need the owner — /stop in
      // Telegram removes the chat, or connect the wallet to delete.
      if (
        !window.confirm(
          "Forget this watched address on this device? Your Telegram link and server data stay — send /stop in Telegram to remove the chat, or connect the wallet to delete everything.",
        )
      ) {
        return;
      }
      setWatchAddress(null);
      localStorage.removeItem("exit-alarm-watch-address");
      setScreen({ name: "welcome" });
      return;
    }
    if (!window.confirm("Unlink Telegram and delete your watched data? Your wallet will ask you to sign to prove it's yours.")) return;
    try {
      const auth = await authFor("unlink");
      if (!auth) {
        window.alert("This wallet can't sign messages. Send /stop in Telegram to unlink instead.");
        return;
      }
      await api.unlink(wallet, auth);
    } catch {
      window.alert("Unlink didn't go through — nothing was deleted. Try again, or send /stop in Telegram.");
      return;
    }
    setWatchAddress(null);
    localStorage.removeItem("exit-alarm-watch-address");
    setScreen({ name: "welcome" });
  }, [wallet, readOnly, authFor]);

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
          readOnly={readOnly}
          authFor={authFor}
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
        <Settings
          wallet={wallet}
          readOnly={readOnly}
          authFor={authFor}
          theme={theme}
          onTheme={setTheme}
          onUnlink={unlink}
        />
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
