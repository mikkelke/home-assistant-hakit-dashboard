import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createHouse } from './fixtures/house';
import { mockHa } from './mock/ha';
import { mockNetwork } from './mock/network';
import { BASE, ORIGIN, openDashboard } from './session';

const LIBRARY = new URL('../node_modules/home-assistant-js-websocket/dist/', import.meta.url);

const PARENT = `<!doctype html><body><script type="module">
  import { createConnection, createLongLivedTokenAuth, subscribeConfig, subscribeEntities, subscribeServices } from '/connection/index.js';
  const auth = createLongLivedTokenAuth('${ORIGIN}', 'harness');
  window.hassConnection = createConnection({ auth }).then(conn => ({ auth, conn }));
  const { conn } = await window.hassConnection;
  for (const subscribe of [subscribeEntities, subscribeConfig, subscribeServices]) subscribe(conn, () => {});
  const frame = document.createElement('iframe');
  frame.src = '${BASE}';
  frame.style = 'width:100%;height:800px';
  document.body.append(frame);
</script></body>`;

/** Opens the dashboard as Home Assistant does: in a frame that uses the parent page's connection. */
async function openInHomeAssistant(page: Page) {
  const fixture = createHouse();
  await mockHa(page, fixture);
  await mockNetwork(page, fixture, BASE);
  await page.route(`${ORIGIN}/parent`, route => route.fulfill({ contentType: 'text/html', body: PARENT }));
  await page.route(`${ORIGIN}/connection/*`, route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: readFileSync(new URL(new URL(route.request().url()).pathname.replace('/connection/', ''), LIBRARY), 'utf8'),
    })
  );
  await page.clock.setFixedTime(fixture.now);
  await page.goto(`${ORIGIN}/parent`);
}

const subscriptions = (page: Page) =>
  page.evaluate(async () => {
    const { conn } = await (window as unknown as { hassConnection: Promise<{ conn: { commands: Map<number, unknown> } }> }).hassConnection;
    return conn.commands.size;
  });

/** The count once it has stood still for a second. */
async function settledSubscriptions(page: Page) {
  await expect.poll(() => page.frameLocator('iframe').locator('svg').count(), { timeout: 15_000 }).toBeGreaterThan(20);
  let count = -1;
  for (let next = await subscriptions(page); next !== count; next = await subscriptions(page)) {
    count = next;
    await page.waitForTimeout(1000);
  }
  return count;
}

test('a reload leaves no subscription behind on the connection of Home Assistant', async ({ page }) => {
  await openInHomeAssistant(page);
  const fresh = await settledSubscriptions(page);
  expect(fresh).toBeGreaterThan(5);
  for (let reload = 0; reload < 3; reload += 1) {
    await page.evaluate(() => document.querySelector('iframe')!.contentWindow!.location.reload());
    await page.waitForTimeout(500);
    await settledSubscriptions(page);
  }
  expect(await settledSubscriptions(page)).toBeLessThanOrEqual(fresh);
});

test('no page asks the internet for an icon', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', request => {
    if (/iconify|unisvg|simplesvg/.test(request.url())) asked.push(request.url());
  });
  await openDashboard(page, createHouse());
  for (const hash of ['#now', '#energy', '#heating', '#lists', '#room=kitchen', '#room=guest_bathroom']) {
    await page.evaluate(next => void (location.hash = next), hash);
    await page.waitForTimeout(700);
  }
  expect(asked).toEqual([]);
});
