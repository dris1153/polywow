const HOUR_MS = 3_600_000;
// Candles are confirmed by OKX a few seconds after the hour; scanning right at :00 would see stale data.
const AFTER_HOUR_DELAY_MS = 10_000;

/** Runs `job` at every 1H close + 10s (UTC) and on demand; never two runs at once. */
export class ScanScheduler {
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopped = false;

  constructor(private readonly job: () => Promise<void>) {}

  start(runNow = true): void {
    this.stopped = false;
    if (runNow) void this.run();
    this.arm();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** False when a cycle is already running. */
  triggerNow(): boolean {
    if (this.running) return false;
    void this.run();
    return true;
  }

  get isRunning(): boolean {
    return this.running;
  }

  private arm(after = Date.now()): void {
    if (this.stopped) return;
    const next = Math.floor((after - AFTER_HOUR_DELAY_MS) / HOUR_MS) * HOUR_MS + HOUR_MS + AFTER_HOUR_DELAY_MS;
    this.timer = setTimeout(() => {
      void this.run();
      this.arm(next + 1); // arm from the target, not the clock: a timer firing early must not re-arm the same boundary
    }, Math.max(0, next - Date.now()));
    this.timer.unref();
  }

  private async run(): Promise<void> {
    if (this.running) {
      console.warn('Scan skipped: previous cycle still running');
      return;
    }
    this.running = true;
    try {
      await this.job();
    } catch (err) {
      console.error('Scan cycle failed:', err instanceof Error ? err.message : err);
    } finally {
      this.running = false;
    }
  }
}
