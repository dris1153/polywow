// npm run funding:sync  (research only; public Binance USDT-M funding history matched by base asset, resumable)
// Hypothesis 4 needs years of funding and OKX keeps about 3 months, so Binance is used as a proxy. Only ticker names are sent.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/server/config';
import { openDatabase } from '../src/server/db/database';
import { HistoryStore } from '../src/server/db/history-store';

if (existsSync('.env')) process.loadEnvFile('.env');

const URL_BASE = 'https://fapi.binance.com/fapi/v1/fundingRate';
const START = Date.parse('2022-11-01T00:00:00Z');
const PAGE = 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function page(symbol: string, startTime: number): Promise<{ fundingTime: number; fundingRate: string }[] | 'unknown'> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`${URL_BASE}?symbol=${symbol}&startTime=${startTime}&limit=${PAGE}`);
    if (res.status === 429 || res.status === 418) {
      await sleep(30_000 * (attempt + 1));
      continue;
    }
    const body = (await res.json().catch(() => null)) as unknown;
    if (res.status === 400) return 'unknown'; // no such symbol on Binance
    if (!res.ok || !Array.isArray(body)) throw new Error(`Binance ${symbol}: HTTP ${res.status}`);
    return body;
  }
  throw new Error(`Binance ${symbol}: rate limited`);
}

const config = loadConfig();
const db = openDatabase(join(config.dataDir, 'polywow.db'));
try {
  const history = new HistoryStore(db);
  const unmatched: string[] = [];
  let matched = 0;
  for (const instId of history.instruments()) {
    const symbol = `${instId.replace(/-USDT-SWAP$/, '')}USDT`;
    let from = (history.refFundingLast(instId) ?? START - 1) + 1;
    let saved = 0;
    let known = true;
    for (;;) {
      const rows = await page(symbol, from);
      if (rows === 'unknown') {
        known = false;
        break;
      }
      if (rows.length === 0) break;
      history.saveRefFunding(instId, rows.map((r) => ({ fundingTime: r.fundingTime, rate: Number(r.fundingRate) })));
      saved += rows.length;
      from = rows.at(-1)!.fundingTime + 1;
      if (rows.length < PAGE) break;
      await sleep(150);
    }
    if (known) matched++;
    else unmatched.push(instId);
    console.log(`${instId} -> ${symbol}: ${known ? `+${saved} settlements` : 'not on Binance (ineligible)'}`);
    await sleep(150);
  }
  console.log(`\n${matched} matched, ${unmatched.length} unmatched: ${unmatched.join(', ') || '-'}`);
} finally {
  db.close();
}
