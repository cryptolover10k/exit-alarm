import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Logo } from "../components/Logo";

function FeatureRow({
  icon,
  title,
  body,
}: {
  icon: string;
  title: string;
  body: string;
}) {
  return (
    <li className="flex gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surf2" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d={icon} />
        </svg>
      </span>
      <span>
        <span className="block font-display text-[16px] font-semibold">{title}</span>
        <span className="block text-sm text-text2">{body}</span>
      </span>
    </li>
  );
}

export function Welcome({ onWatchAddress }: { onWatchAddress: (address: string) => void }) {
  const { connected } = useWallet();
  const [address, setAddress] = useState("");
  const [showWatch, setShowWatch] = useState(false);

  return (
    <div className="px-6 pb-28 pt-10">
      <div className="flex justify-center">
        <Logo size={84} label />
      </div>
      <h1 className="mt-6 text-center font-display text-[30px] font-semibold leading-tight">
        Know before it&rsquo;s gone.
      </h1>
      <p className="mt-3 text-center text-[15px] leading-relaxed text-text2">
        Exit Alarm watches the tokens you already hold and messages your phone if something goes
        wrong.
      </p>

      <ul className="mt-8 space-y-5">
        <FeatureRow
          icon="M12 3v10 M12 17.5a1.5 1.5 0 1 0 0 .01 M10.3 3.8a9 9 0 1 1-3.6 7.2"
          title="Liquidity pulled"
          body="The pool you'd sell into is being drained."
        />
        <FeatureRow
          icon="M3 17l5-6 4 3 6-8 3 4 M3 21h18"
          title="Big holders selling"
          body="The creator or a top-10 holder is dumping."
        />
        <FeatureRow
          icon="M12 3l9 16H3z M12 10v4 M12 17.5a1 1 0 1 0 0 .01"
          title="Can't sell"
          body="The token blocks sells or has no buyers left."
        />
      </ul>

      <div className="mt-10">
        <WalletMultiButton className="!h-[52px] !w-full !justify-center !rounded-[14px] !bg-primary !font-display !text-[16px] !font-semibold !text-on-primary" />
        {connected && (
          <p className="mt-3 text-center text-sm text-green-text">Wallet connected.</p>
        )}
      </div>

      <div className="mt-4 text-center">
        <button
          type="button"
          onClick={() => setShowWatch((v) => !v)}
          className="text-sm font-medium text-text2 underline underline-offset-4"
          aria-expanded={showWatch}
        >
          Watch an address instead (read only)
        </button>
        {showWatch && (
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (address.trim()) onWatchAddress(address.trim());
            }}
          >
            <label htmlFor="watch-address" className="sr-only">
              Wallet address to watch
            </label>
            <input
              id="watch-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Solana wallet address"
              autoComplete="off"
              className="min-w-0 flex-1 rounded-[12px] border border-border bg-surf px-3 py-3 font-mono text-xs text-text placeholder:text-muted"
            />
            <button
              type="submit"
              className="h-[48px] shrink-0 rounded-[14px] bg-primary px-4 font-display text-sm font-semibold text-on-primary"
            >
              Watch
            </button>
          </form>
        )}
      </div>

      <p className="mt-8 text-center text-xs leading-relaxed text-muted">
        You always sign. Exit Alarm never moves your money. Token data by CoinGecko.
      </p>
    </div>
  );
}
