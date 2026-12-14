import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import manifest from '../manifest.json' with { type: 'json' };

// Playwright's full Chromium supports extensions in its new headless mode.
export const browserOptions = {
  channel: 'chromium',
  headless: !process.argv.includes('--headed'),
  ...(process.env.ACCANTO_CHROME_EXECUTABLE ? { executablePath: resolve(process.env.ACCANTO_CHROME_EXECUTABLE) } : {}),
};

export const artifactDirectory = (suite) => resolve(process.env.ACCANTO_ARTIFACT_DIR || 'test-results', suite);

export async function backgroundWorker(context) {
  const path = `/${manifest.background.service_worker}`;
  const matches = worker => {
    const url = new URL(worker.url());
    return url.protocol === 'chrome-extension:' && url.pathname === path;
  };
  try {
    let worker = context.serviceWorkers().find(matches)
      ?? await context.waitForEvent('serviceworker', { predicate: matches, timeout: 10000 });
    const { promise: deadline, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error(`Extension runtime unavailable in ${worker.url()} after 5s`)), 5000);
    // A worker can stop or reload between the find and the probe, and Playwright
    // then throws from evaluate instead of answering false. Follow the live
    // worker and keep asking until the deadline, so a restart is not a failure.
    const ready = async current => {
      try {
        return await current.evaluate(() => !!globalThis.chrome?.runtime?.id);
      } catch {
        return false;
      }
    };
    try {
      while (!await Promise.race([deadline, ready(worker)])) {
        worker = context.serviceWorkers().find(matches) ?? worker;
        await Promise.race([deadline, delay(25)]);
      }
      return worker;
    } finally { clearTimeout(timer); }
  } catch (cause) {
    const urls = context.serviceWorkers().map(worker => worker.url());
    throw new Error(`Waiting for chrome-extension://<id>${path}. Workers: ${urls.join(', ') || 'none'}`, { cause });
  }
}

export function liveModelSettings() {
  const endpoint = process.env.ACCANTO_MODEL_ENDPOINT?.replace(/\/+$/, '');
  const modelId = process.env.ACCANTO_MODEL_ID;
  const apiKey = process.env.ACCANTO_MODEL_API_KEY;
  if (!endpoint || !modelId || !apiKey) throw new Error('Live checks require ACCANTO_MODEL_ENDPOINT, ACCANTO_MODEL_ID and ACCANTO_MODEL_API_KEY. No personal config files are read.');
  const url = new URL(endpoint);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('ACCANTO_MODEL_ENDPOINT must be an HTTP(S) base URL without embedded credentials, query or fragment.');
  return { endpoint, modelId, apiKey };
}
