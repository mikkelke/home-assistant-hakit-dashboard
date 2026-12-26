import { expect, test, type Page } from '@playwright/test';
import { createHouse } from './fixtures/house';
import { openDashboard, type Session } from './session';

type Point = [x: number, y: number];

async function openLight(page: Page, brightness: number | null): Promise<Session> {
  const house = createHouse();
  const light = house.states.get('light.dining_room_lights')!;
  light.state = brightness === null ? 'off' : 'on';
  light.attributes = { ...light.attributes, brightness, color_mode: brightness === null ? null : 'color_temp', color_temp_kelvin: 2200 };
  const session = await openDashboard(page, house, { hash: '#room=dining_room', expanded: true });
  await page.locator('.light-row .drag-strip').scrollIntoViewIfNeeded();
  return session;
}

/** Drags a finger over the strip; x is in strip widths, y in pixels from its middle. */
async function drag(page: Page, points: Point[], steps = 30): Promise<void> {
  const strip = page.locator('.light-row .drag-strip');
  await strip.click({ trial: true });
  const box = (await strip.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const at = ([x, y]: Point) => ({ x: box.x + box.width * x, y: box.y + box.height / 2 + y });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(points[0])] });
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1], points[i]];
    for (let step = 1; step <= steps; step++) {
      const part = step / steps;
      const point: Point = [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(point)] });
    }
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const sent = (session: Session) => session.ha.calls.filter(call => call.domain === 'light');

const DRAGS: Record<string, Point[]> = {
  level: [
    [0.8, 0],
    [0.3, 0],
  ],
  sloping: [
    [0.8, 0],
    [0.3, 40],
  ],
  'first down, then sideways': [
    [0.8, 0],
    [0.8, 30],
    [0.3, 40],
  ],
};

for (const [name, points] of Object.entries(DRAGS)) {
  test(`a ${name} drag of half a strip takes about 50 points off the brightness, once`, async ({ page }) => {
    const session = await openLight(page, 184);
    await drag(page, points);
    await expect.poll(() => sent(session).length).toBe(1);
    const [call] = sent(session);
    expect(call.service).toBe('turn_on');
    expect(Math.abs(Number(call.data.brightness_pct) - 22)).toBeLessThanOrEqual(5);
    await expect(page.locator('.light-row .drag-strip-value')).toHaveText(`${call.data.brightness_pct}%`);
  });
}

test('a tap on the strip leaves the light alone', async ({ page }) => {
  const session = await openLight(page, 184);
  await drag(page, [[0.2, 0]]);
  await page.waitForTimeout(300);
  expect(sent(session)).toEqual([]);
});

test('a small sideways drift stays below the touch threshold', async ({ page }) => {
  const session = await openLight(page, 184);
  await drag(
    page,
    [
      [0.2, 0],
      [0.21, 0],
    ],
    1
  );
  await page.waitForTimeout(300);
  expect(sent(session)).toEqual([]);
});

test('a drag on a light that is off turns it on at that level', async ({ page }) => {
  const session = await openLight(page, null);
  await expect(page.locator('.light-row .drag-strip-value')).toHaveText('off');
  await drag(page, [
    [0.2, 0],
    [0.45, 0],
  ]);
  await expect.poll(() => sent(session).length).toBe(1);
  expect(Math.abs(Number(sent(session)[0].data.brightness_pct) - 22)).toBeLessThanOrEqual(5);
});

test('the strip is wide enough to aim with a finger', async ({ page }) => {
  await openLight(page, 184);
  const strip = (await page.locator('.light-row .drag-strip').boundingBox())!;
  expect(strip.width).toBeGreaterThan(250);
});

test('one touch move counts the full half strip', async ({ page }) => {
  const session = await openLight(page, 184);
  await drag(page, DRAGS.level, 1);
  await expect.poll(() => sent(session)).toMatchObject([{ service: 'turn_on', data: { brightness_pct: 22 } }]);
  await expect(page.locator('.light-row .drag-strip-value')).toHaveText('22%');
});

test('two quick taps toggle the light back before the store publishes the first change', async ({ page }) => {
  const session = await openLight(page, 184);
  const name = page.locator('.light-row .light-name');
  const level = page.locator('.light-row .drag-strip-value');
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  session.ha.setState('light.dining_room_lights', 'off');
  await expect(level).toHaveText('off');
  await name.tap();
  await expect(page.locator('.light-row')).toHaveClass(/is-on/);
  session.ha.setState('light.dining_room_lights', 'on');
  await page.clock.runFor(100);
  await name.tap();
  await expect.poll(() => sent(session).map(call => call.service)).toEqual(['turn_on', 'turn_off']);
  await page.clock.runFor(150);
  await expect(page.locator('.light-row')).not.toHaveClass(/is-on/);
  session.ha.setState('light.dining_room_lights', 'off');
  await page.clock.runFor(1100);
  await expect(page.locator('.light-row')).not.toHaveClass(/is-on/);
  await expect(level).toHaveText('off');
});

test('a single touch on a quick dot toggles once', async ({ page }) => {
  const session = await openLight(page, null);
  await page.locator('.light-quick-dot').tap();
  await page.waitForTimeout(300);
  expect(sent(session).map(call => call.service)).toEqual(['turn_on']);
});

test('holding a quick dot opens the color picker without toggling', async ({ page }) => {
  const session = await openLight(page, null);
  const dot = page.locator('.light-quick-dot');
  await dot.tap({ trial: true });
  const box = (await dot.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
  await expect(page.locator('.color-picker-modal')).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.color-picker-modal')).toBeVisible();
  expect(sent(session)).toEqual([]);
});
