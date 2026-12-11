/**
 * Logo — option D, "Watched coin" (spec §8.1).
 * The "!" is a cut-out: its fill is always the colour of the background the
 * mark sits on. On dark backgrounds the coin and inner arc are #F5F5F2 and
 * the "!" is the dark background colour; on light it is the reverse.
 * The outer arc is always #E5484D.
 */
export function Logo({
  size = 64,
  theme = "dark",
  ground,
  label = false,
}: {
  size?: number;
  theme?: "dark" | "light";
  /** Background colour the mark sits on (the "!" cut-out colour). Defaults to the theme bg. */
  ground?: string;
  /** Set role="img" + aria-label when the logo stands alone (spec §8.6). */
  label?: boolean;
}) {
  const isDark = theme === "dark";
  const coin = isDark ? "#F5F5F2" : "#0F1115";
  const cutout = ground ?? (isDark ? "#0F1115" : "#F5F5F2");
  const innerArc = coin;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      role={label ? "img" : undefined}
      aria-label={label ? "Exit Alarm" : undefined}
    >
      <circle cx="25" cy="39" r="17" fill={coin} />
      <rect x="22.6" y="29" width="4.8" height="12" rx="2.4" fill={cutout} />
      <circle cx="25" cy="46.5" r="2.7" fill={cutout} />
      <path
        d="M29.4 16.3A23 23 0 0 1 47.7 34.6"
        fill="none"
        stroke={innerArc}
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M31 6.6A32.5 32.5 0 0 1 57.4 33"
        fill="none"
        stroke="#E5484D"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Wordmark: "Exit Alarm" in Space Grotesk 600, letter-spacing -0.02em. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span
      className={`font-display font-semibold tracking-[-0.02em] ${className}`}
    >
      Exit Alarm
    </span>
  );
}
