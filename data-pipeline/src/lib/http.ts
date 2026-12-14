import fs from 'node:fs';
import path from 'node:path';
import { USER_AGENT } from './config.js';

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function httpGet(
  url: string,
  opts: { retries?: number; timeoutMs?: number; accept?: string } = {},
): Promise<Response> {
  const retries = opts.retries ?? 3;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, ...(opts.accept ? { Accept: opts.accept } : {}) },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      });
      // Retry on throttling / transient server errors; let 4xx (e.g. 400 "too many nodes") through.
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status} for ${url}`);
        await sleep(2000 * (attempt + 1) ** 2);
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      await sleep(2000 * (attempt + 1));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function downloadToFile(url: string, file: string): Promise<void> {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const res = await httpGet(url, { timeoutMs: 600_000 });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  const tmp = file + '.part';
  const out = fs.createWriteStream(tmp);
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
  }
  await new Promise<void>((r, j) => {
    out.on('error', j);
    out.end(() => r());
  });
  fs.renameSync(tmp, file);
}
