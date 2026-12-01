import { describe, expect, it } from 'vitest';
import { ScanScheduler } from './scan-scheduler';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('ScanScheduler', () => {
  it('runs on start, refuses overlapping manual triggers, and allows another run when idle', async () => {
    let runs = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const scheduler = new ScanScheduler(async () => {
      runs++;
      await gate;
    });
    scheduler.start();
    await delay(10);
    expect(runs).toBe(1);
    expect(scheduler.isRunning).toBe(true);
    expect(scheduler.triggerNow()).toBe(false);

    release();
    await delay(10);
    expect(scheduler.isRunning).toBe(false);
    expect(scheduler.triggerNow()).toBe(true);
    await delay(10);
    expect(runs).toBe(2);
    scheduler.stop();
  });

  it('survives a failing job and keeps accepting triggers', async () => {
    let runs = 0;
    const scheduler = new ScanScheduler(async () => {
      runs++;
      throw new Error('boom');
    });
    const originalError = console.error;
    console.error = () => {};
    try {
      scheduler.start(false);
      expect(scheduler.triggerNow()).toBe(true);
      await delay(10);
      expect(scheduler.triggerNow()).toBe(true);
      await delay(10);
      expect(runs).toBe(2);
    } finally {
      console.error = originalError;
      scheduler.stop();
    }
  });
});
