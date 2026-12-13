import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

// The shared Firefox harness is integrated separately. An explicit path lets
// isolated worktree writers qualify the same unmodified shipping artifact.
const harness = process.env.ACCANTO_FIREFOX_HARNESS
  ? pathToFileURL(process.env.ACCANTO_FIREFOX_HARNESS).href
  : new URL('./test/firefox-browser.mjs', import.meta.url).href;
const { launchFirefox, By } = await import(harness);
const { fixtureServer, scripted, ready, code, tabId } = await import(new URL('./firefox-fixtures.mjs', harness));
const fixture = await fixtureServer();
let h;
try {
  h = await launchFirefox('fallback');
  await scripted(h);
  const controller = await h.driver.getWindowHandle();
  const toolbarPage = `${fixture.origin}/toolbar`;
  const toolbarTab = await h.newTab(toolbarPage);
  const widgetId = h.id.replace(/[^a-z0-9_-]/gi, '_') + '-browser-action';
  const tabsBeforeClick = (await h.driver.getAllWindowHandles()).length;
  await h.driver.setContext('chrome');
  try {
    await h.driver.executeScript(id => {
      window.CustomizableUI.addWidgetToArea(id, window.CustomizableUI.AREA_NAVBAR);
    }, widgetId);
    await h.driver.findElement(By.css(`#${widgetId} .unified-extensions-item-action-button`)).click();
  } finally { await h.driver.setContext('content'); }
  await h.driver.wait(() => h.privileged(() => {
    const panel = document.getElementById('sidebar').contentDocument?.getElementById('webext-panels-browser');
    return panel?.currentURI?.spec.includes('conversation=');
  }), 10000, 'Toolbar opens the real sidebar and binds its conversation');
  assert.equal(await h.driver.getWindowHandle(), toolbarTab);
  assert.equal((await h.driver.getAllWindowHandles()).length, tabsBeforeClick);
  assert.equal(await h.evaluate(() => !!document.querySelector('[data-accanto-companion]')), false);
  await h.driver.switchTo().window(controller);
  await h.wait(() => chrome.extension.getViews({ type: 'sidebar' })[0]?.document.getElementById('status')?.textContent.includes('Ready'), 'Sidebar chat ready');
  assert.equal(await h.evaluate(() => {
    const [sidebar] = chrome.extension.getViews({ type: 'sidebar' });
    return Number(new URL(sidebar.location.href).searchParams.get('tab'));
  }), await tabId(h, toolbarPage));
  await h.evaluate(() => {
    const [{ document: panel }] = chrome.extension.getViews({ type: 'sidebar' });
    panel.getElementById('prompt').value = 'Code: text(JSON.parse(await tools.inspect_tab({})).title);';
    panel.getElementById('send').click();
  });
  await h.wait(() => chrome.extension.getViews({ type: 'sidebar' })[0]?.document.querySelector('article.toolResult')?.textContent.includes('Firefox invoice'), 'Sidebar reads the source via toolbar activeTab');
  await h.privileged(() => window.SidebarController.hide());
  await h.grantOrigins([`${fixture.origin}/*`]);
  const hostTab = await h.newTab(`${fixture.origin}/main`);
  await h.wait(() => !!document.querySelector('[data-accanto-companion]'), 'Website launcher');
  const shadow = await h.driver.findElement(By.css('[data-accanto-companion]')).getShadowRoot();
  const handles = await h.driver.getAllWindowHandles();
  await (await shadow.findElement(By.css('.launcher'))).click();
  await h.driver.wait(async () => (await h.driver.getAllWindowHandles()).length === handles.length + 1, 10000, 'One click opens the chat window');
  const panel = (await h.driver.getAllWindowHandles()).find(handle => !handles.includes(handle));
  assert.deepEqual(await shadow.findElements(By.css('iframe')), [], 'The launcher creates no embedded frame');
  assert.equal(await h.driver.getWindowHandle(), hostTab);
  await h.driver.switchTo().window(panel);
  await ready(h);
  const id = await tabId(h, `${fixture.origin}/main`);
  assert.equal(Number(await h.evaluate(() => new URL(location.href).searchParams.get('tab'))), id);
  assert.equal(await h.evaluate(async () => (await chrome.windows.getCurrent()).type), 'popup');
  assert.match(await code(h, 'text(JSON.parse(await tools.inspect_tab({})).title);'), /Firefox invoice/);
  const conversationUrl = await h.driver.getCurrentUrl();
  // Firefox popup windows have no tab strip. Open the duplicate in the main window.
  await h.driver.switchTo().window(controller);
  const duplicate = await h.newTab(conversationUrl);
  await h.wait(() => document.getElementById('panel-owner')?.hidden === false, 'Duplicate standalone cannot silently acquire ownership');
  assert.equal(await h.evaluate(() => document.getElementById('send').disabled), true);
  await h.click('#continue-here');
  await ready(h);
  assert.match(await h.text('#transcript'), /Firefox invoice/, 'Ownership transfer preserves the transcript');
  await h.driver.switchTo().window(panel);
  await h.wait(() => document.getElementById('send')?.disabled, 'Original chat relinquishes ownership');
  await h.driver.switchTo().window(duplicate);
  await h.newTab(`${fixture.origin}/document.pdf`);
  await h.newTab(`${h.base}panel.html?settings=1`);
  const pdfTab = await tabId(h, `${fixture.origin}/document.pdf`);
  await h.open(`panel.html?tab=${pdfTab}`);
  await ready(h);
  await h.evaluate(() => { document.getElementById('prompt').value = 'Inspect this tab'; document.getElementById('send').click(); });
  await h.wait(() => document.getElementById('status')?.textContent.includes('native PDF viewer'), 'Native PDF honest fallback');
  assert.match(await h.text('#status'), /attach the PDF file instead/);
  await h.screenshot('native-pdf-file-fallback');
  console.log('PASS Firefox sidebar and fallback: toolbar chat, one-click floating launcher, source reads, shared ownership, native PDF guidance');
} catch (error) {
  await h?.failure(error);
  process.exitCode = 1;
} finally {
  await h?.close();
  await fixture.close();
}
