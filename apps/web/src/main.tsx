import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// Fonts (bundled via @fontsource — no Google Fonts dependency at runtime).
import "@fontsource/space-grotesk/600.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";

// Mobile Wallet Adapter (Seeker / Solana Mobile). Guarded: harmless on desktop.
try {
  const { registerMwa } = await import("@solana-mobile/wallet-standard-mobile");
  registerMwa({
    appIdentity: { name: "Exit Alarm", uri: "https://exitalarm.govmind.xyz" },
    chains: ["solana:mainnet"],
  });
} catch {
  // MWA not available (desktop browser) — wallet adapters still work.
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
