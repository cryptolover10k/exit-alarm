/**
 * Call budget meter (spec §4.1). Analyst access is about 500 calls/min and
 * 500k calls/month — confirm on the API dashboard. The watcher backs off to
 * 5-minute polling above 70% of the monthly budget.
 *
 * The meter counts calls in this process. It is not a substitute for the
 * dashboard figure: on restart the counts reset, and the monthly figure is
 * an estimate from the process start. The /api/health endpoint exposes it.
 */
export interface BudgetSnapshot {
  callsToday: number;
  callsThisMonth: number;
  monthlyLimit: number;
  /** True when callsThisMonth >= 70% of the monthly limit. */
  over70Percent: boolean;
  /** Poll interval the watcher should use right now, seconds. */
  pollIntervalSeconds: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export class BudgetMeter {
  private callsToday = 0;
  private callsThisMonth = 0;
  private dayStart = Date.now();
  private monthStart = Date.now();
  private readonly monthlyLimit: number;

  constructor(monthlyLimit = 500_000) {
    this.monthlyLimit = monthlyLimit;
  }

  recordCall(): void {
    const now = Date.now();
    if (now - this.dayStart >= DAY_MS) {
      this.dayStart = now;
      this.callsToday = 0;
    }
    const d = new Date(now);
    const monthStartDate = new Date(this.monthStart);
    if (
      d.getUTCFullYear() !== monthStartDate.getUTCFullYear() ||
      d.getUTCMonth() !== monthStartDate.getUTCMonth()
    ) {
      this.monthStart = now;
      this.callsThisMonth = 0;
    }
    this.callsToday += 1;
    this.callsThisMonth += 1;
  }

  snapshot(): BudgetSnapshot {
    const over70 = this.callsThisMonth >= 0.7 * this.monthlyLimit;
    return {
      callsToday: this.callsToday,
      callsThisMonth: this.callsThisMonth,
      monthlyLimit: this.monthlyLimit,
      over70Percent: over70,
      // Back off to 5-minute polling above 70% of the monthly budget.
      pollIntervalSeconds: over70 ? 300 : 90,
    };
  }
}
