import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { hostPermission } from './host-permission.js';

// Run the production handler with controlled browser API completions. These
// exercise feedback races, not the browser's native permission prompt.
const source = await readFile(new URL('./panel.js', import.meta.url), 'utf8');
const handler = source.slice(source.indexOf('  let allSitesAllowed = false;'), source.indexOf('  const searchCredentials ='));
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
async function setup({ initiallyAllowed = false, firefox = false, session: seeded = {} } = {}) {
  let allowed = initiallyAllowed;
  const session = { ...seeded };
  const elements = {
    'all-sites': { addEventListener: (_, fn) => { elements.click = fn; } },
    'access-status': {}, 'all-sites-help': {}, 'search-provider': { value: 'exa' },
  };
  const listeners = [];
  const requests = [];
  const pendingContains = [];
  let delayContains = false;
  const chrome = {
    permissions: {
      contains: () => {
        if (!delayContains) return Promise.resolve(allowed);
        const result = deferred();
        pendingContains.push({ ...result, allowed });
        return result.promise;
      },
      request: options => {
        const result = deferred();
        requests.push({ ...result, options });
        return result.promise;
      },
      remove: async () => { allowed = false; listeners.forEach(fn => fn()); },
      onAdded: { addListener: fn => listeners.push(fn) },
      onRemoved: { addListener: fn => listeners.push(fn) },
    },
    runtime: { getManifest: () => ({ host_permissions: ['file:///*', 'https://mcp.exa.ai/*'] }) },
    storage: {
      local: { get: async () => ({}) },
      session: {
        get: async key => (key in session ? { [key]: session[key] } : {}),
        set: async data => { Object.assign(session, data); },
        remove: async key => { delete session[key]; },
      },
    },
  };
  await new AsyncFunction('$', 'chrome', 'allSiteOrigins', 'endpoint', 'searchOrigins', 'showAttachment', 'savedProvider', 'hostPermission', 'firefox', handler)(
    id => elements[id], chrome, ['http://*/*', 'https://*/*'], 'https://model.example/v1',
    { exa: 'https://mcp.exa.ai/*', brave: 'https://api.search.brave.com/*' },
    async () => {}, () => 'brave', value => hostPermission(value, {}), firefox,
  );
  // Drain deferred contains() reads until the flow settles, so no read is left
  // pending and the assertion order stays deterministic.
  const settle = async promise => {
    let done = false;
    let failure;
    promise.then(() => { done = true; }, error => { done = true; failure = error; });
    for (let i = 0; i < 200 && !done; i++) {
      await Promise.resolve();
      for (const pending of pendingContains.splice(0)) pending.resolve(pending.allowed);
    }
    if (!done) throw new Error('The permission flow did not settle; a contains() read was left pending');
    if (failure) throw failure;
  };
  return {
    elements, requests, session, settle,
    change: value => { allowed = value; listeners.forEach(fn => fn()); },
    delayContains: () => { delayContains = true; },
  };
}

test('first request, denial, retry, and grant show current feedback', async () => {
  const { elements, requests, change } = await setup();
  const first = elements.click();
  assert.equal(requests.length, 1, 'Request must run synchronously inside the click gesture');
  assert.equal(elements['all-sites'].disabled, true);
  assert.match(elements['access-status'].textContent, /Confirm website access in Chrome/);
  await elements.click();
  assert.equal(requests.length, 1, 'Repeated clicks must not start overlapping requests');
  requests[0].resolve(false);
  await first;
  assert.match(elements['access-status'].textContent, /declined/);
  assert.equal(elements['all-sites'].disabled, false);
  const retry = elements.click();
  assert.match(elements['access-status'].textContent, /Confirm website access in Chrome/);
  assert.doesNotMatch(elements['access-status'].textContent, /declined/);
  change(true);
  await Promise.resolve();
  requests[1].resolve(true);
  await retry;
  assert.match(elements['access-status'].textContent, /All websites allowed/);
  assert.equal(elements['all-sites'].disabled, false);
  assert.equal(elements['all-sites'].textContent, 'Remove all-site access');
});

test('Chrome removal reconfirms service access inside the same gesture', async () => {
  const { elements, requests } = await setup({ initiallyAllowed: true });
  const removal = elements.click();
  // Service reconfirmation is issued inside the click gesture, before removal settles.
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].options.origins, ['https://mcp.exa.ai/*', 'https://model.example/*', 'https://api.search.brave.com/*']);
  assert.match(elements['access-status'].textContent, /Confirm model and search service access in Chrome/);
  assert.equal(elements['all-sites'].disabled, true);
  requests[0].resolve(false);
  await removal;
  assert.match(elements['access-status'].textContent, /Website access removed. Reconnect/);
  assert.equal(elements['all-sites'].disabled, false);
});

test('Firefox removal asks for service reconfirmation in a second gesture', async () => {
  const { elements, requests, settle, delayContains } = await setup({ initiallyAllowed: true, firefox: true });
  delayContains();
  const removal = elements.click();
  await settle(removal);
  assert.equal(requests.length, 0, 'Never request a permission after asynchronous removal');
  assert.match(elements['access-status'].textContent, /Website access removed/);
  assert.equal(elements['all-sites'].textContent, 'Restore service access');
  const restore = elements.click();
  assert.equal(requests.length, 1, 'Restore requests synchronously in the second gesture');
  assert.deepEqual(requests[0].options.origins, ['https://mcp.exa.ai/*', 'https://model.example/*', 'https://api.search.brave.com/*']);
  assert.match(elements['access-status'].textContent, /Confirm model and search service access in your browser/);
  assert.equal(elements['all-sites'].disabled, true);
  requests[0].resolve(false);
  await settle(restore);
  assert.match(elements['access-status'].textContent, /Service access declined/);
  assert.equal(elements['all-sites'].disabled, false);
});

test('a pending reconnect survives a panel reload', async () => {
  const { elements, session } = await setup({ firefox: true, session: { reconnectServices: ['https://mcp.exa.ai/*'] } });
  // Without session storage the affordance vanishes exactly when the grants are
  // still missing, so the button must reflect the reloaded pending set.
  assert.equal(elements['all-sites'].textContent, 'Restore service access');
  assert.match(elements['all-sites-help'].textContent, /Restoring reconnects only/);
  assert.deepEqual(session.reconnectServices, ['https://mcp.exa.ai/*']);
});

test('a grant made elsewhere clears the pending reconnect', async () => {
  const { elements, session } = await setup({ firefox: true, initiallyAllowed: true, session: { reconnectServices: ['https://mcp.exa.ai/*'] } });
  assert.equal(elements['all-sites'].textContent, 'Remove all-site access');
  assert.equal(session.reconnectServices, undefined);
});
