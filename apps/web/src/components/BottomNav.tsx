export type Tab = "holdings" | "alarms" | "replay" | "settings";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "holdings", label: "Holdings", icon: "M3 7a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M15 7a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z" },
  { id: "alarms", label: "Alarms", icon: "M12 3a6 6 0 0 0-6 6v3.5L4 15v1h16v-1l-2-2.5V9a6 6 0 0 0-6-6z M9.5 19a2.5 2.5 0 0 0 5 0" },
  { id: "replay", label: "Replay", icon: "M3 12a9 9 0 1 0 3-6.7 M3 4v5h5" },
  { id: "settings", label: "Settings", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12a7 7 0 0 0 .1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5A7 7 0 0 0 19 12z" },
];

function TabIcon({ d }: { d: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function BottomNav({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <nav aria-label="Main" className="fixed bottom-0 left-1/2 w-full max-w-[480px] -translate-x-1/2 border-t border-border bg-surf">
      <ul className="grid grid-cols-4">
        {TABS.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onTab(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={`flex min-h-[56px] w-full flex-col items-center justify-center gap-1 text-[11px] ${
                tab === t.id ? "font-semibold text-text" : "text-muted"
              }`}
            >
              <TabIcon d={t.icon} />
              {t.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
