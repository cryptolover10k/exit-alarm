/** Status chips always pair colour with words (spec §8.2). */
export function StatusChip({
  kind,
  label,
}: {
  kind: "red" | "amber" | "green" | "grey";
  label: string;
}) {
  const styles: Record<string, string> = {
    red: "bg-red-bg text-red-text",
    amber: "bg-amber-bg text-amber-text",
    green: "bg-green-bg text-green-text",
    grey: "bg-surf2 text-text2",
  };
  const dots: Record<string, string> = {
    red: "bg-red",
    amber: "bg-amber",
    green: "bg-green",
    grey: "bg-muted",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${styles[kind]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dots[kind]}`} aria-hidden="true" />
      {label}
    </span>
  );
}
