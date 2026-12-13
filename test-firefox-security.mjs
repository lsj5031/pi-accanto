import assert from 'node:assert/strict';
import { launchFirefox, By } from './test/firefox-browser.mjs';
import { fixtureServer, scripted, tabId } from './test/firefox-fixtures.mjs';

const fixture = await fixtureServer();
let h;
try {
  h = await launchFirefox('security');
  await scripted(h);
  const page = await h.newTab(`${fixture.origin}/main`);
  const controller = await h.newTab(`${h.base}panel.html?settings=1`);
  const id = await tabId(h, `${fixture.origin}/main`);
  const denied = await h.evaluate(async tabId => {
    try {
      const results = await chrome.scripting.executeScript({ target: { tabId }, func: () => document.title });
      return results.map(result => ({ error: String(result.error || ''), result: result.result }));
    } catch (error) { return { error: String(error) }; }
  }, id);
  assert.match(JSON.stringify(denied), /permission|access|host|Missing/i, 'No grant must prevent injection');
  await h.grantOrigins([`${fixture.origin}/*`]);
  await h.wait(async () => (await chrome.scripting.getRegisteredContentScripts()).some(script => script.id === 'accanto-companion' && script.matches.includes('http://127.0.0.1/*')), 'Background registers granted origin');
  // Firefox must supply non-empty exact document identity, not just tab/frame.
  const identities = await h.evaluate(tabId => chrome.scripting.executeScript({ target: { tabId }, func: () => document.title }), id);
  assert.equal(typeof identities[0].documentId, 'string');
  assert.ok(identities[0].documentId.length);
  await h.driver.switchTo().window(page);
  await h.driver.navigate().refresh();
  await h.wait(() => !!document.querySelector('[data-accanto-companion]'), 'Granted companion launcher');
  assert.equal(await h.evaluate(async base => {
    try { return (await fetch(base + 'companion.html')).ok; }
    catch { return false; }
  }, h.base), false, 'Firefox does not expose an embedded extension frame to websites');
  await h.driver.switchTo().window(controller);
  const handles = await h.driver.getAllWindowHandles();
  assert.match((await h.evaluate(() => chrome.runtime.sendMessage({ type: 'companion-window' }))).error, /not an authorized/i);
  assert.deepEqual(await h.driver.getAllWindowHandles(), handles, 'An unrelated extension view cannot open a chat window');
  // Reload invalidates the former document even when its URL stays the same.
  await h.driver.switchTo().window(controller);
  await h.evaluate(async tabId => {
    window.previousDocument = (await chrome.scripting.executeScript({ target: { tabId }, func: () => document.title }))[0].documentId;
  }, id);
  await h.driver.switchTo().window(page);
  await h.driver.navigate().refresh();
  await h.driver.switchTo().window(controller);
  const stale = await h.evaluate(async tabId => {
    try {
      const result = await chrome.scripting.executeScript({ target: { tabId, documentIds: [window.previousDocument] }, func: () => document.title });
      return result.map(item => ({ error: String(item.error || ''), result: item.result }));
    } catch (error) { return { error: String(error) }; }
  }, id);
  assert.doesNotMatch(JSON.stringify(stale), /Firefox invoice/, 'Stale document target must never reach replacement document');
  await h.driver.switchTo().window(page);
  await h.wait(() => !!document.querySelector('[data-accanto-companion]'), 'Reload creates a fresh launcher');
  await h.driver.switchTo().window(controller);
  // Genuine removal, not a stubbed permissions API.
  await h.evaluate(origin => chrome.permissions.remove({ origins: ['http://127.0.0.1/*', `${origin}/*`] }), fixture.origin);
  await h.wait(async () => !(await chrome.scripting.getRegisteredContentScripts()).some(script => script.matches.some(match => match.includes('127.0.0.1'))), 'Revocation unregisters fixture origin');
  const revoked = await h.evaluate(async tabId => {
    try { return await chrome.scripting.executeScript({ target: { tabId }, func: () => document.title }); }
    catch (error) { return { error: String(error) }; }
  }, id);
  assert.doesNotMatch(JSON.stringify(revoked), /Firefox invoice/);
  await h.driver.switchTo().window(page);
  await h.wait(() => !document.querySelector('[data-accanto-companion]'), 'Revocation removes the existing companion');
  await h.screenshot('permission-revoked');
  console.log('Verified stale-document rejection, reload, and real permission revocation');
  console.log('PASS Firefox security: grant/injection failure, private extension panel, unauthorized open denied, stale targeting, reload and live permission revocation');
} catch (error) {
  await h?.failure(error);
  process.exitCode = 1;
} finally {
  await h?.close();
  await fixture.close();
}
