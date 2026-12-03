/**
 * e2e check "panel resize" (called from e2e.mjs): the experiment panel's width at desktop size (src/ui/resize.ts).
 *
 *   separator     role, orientation, aria-controls, focusable; limits 280–560 at 1440 px, default 320
 *   drag          the left edge 120 px left = 120 px wider (stored); far left stops at the max; Escape puts it back
 *   keyboard      Right / Left 16 px, Home / End = the limits, Enter = 320 (stored value removed), double-click = 320
 *   max clamp     at 1024 px the panel is held at 45% of the main area (the workspace keeps 420 px or more) and the
 *                 stored width is kept; back at 1440 it comes back
 *   persistence   a new tab opens with the stored width already in its first frame (the <head> script), no jump
 *
 * Leaves the page at the default width and the phone viewport it found.
 */
const KEY = 'khmerophon.panelWidth';

export async function panelResize({ page, context, siteUrl, watch, shot, fail }) {
  const before = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 900 });
  if (!(await page.locator('#panel').evaluate((d) => d.open))) await page.locator('#panel-toggle').click();
  const handle = page.locator('.panel-resizer');
  await handle.waitFor({ state: 'visible', timeout: 5000 });

  const state = () => page.evaluate((key) => {
    const h = document.querySelector('.panel-resizer');
    return {
      width: document.getElementById('panel').getBoundingClientRect().width,
      work: document.querySelector('.work-col').getBoundingClientRect().width,
      main: document.getElementById('main').clientWidth,
      now: Number(h.getAttribute('aria-valuenow')),
      min: Number(h.getAttribute('aria-valuemin')),
      max: Number(h.getAttribute('aria-valuemax')),
      stored: localStorage.getItem(key),
    };
  }, KEY);
  const expectWidth = async (want, what) => {
    const s = await state();
    if (Math.abs(s.width - want) > 0.5 || s.now !== want) fail(`${what}: panel ${s.width} px, aria-valuenow ${s.now}, expected ${want}`);
    return s;
  };
  const drag = async (dx) => {
    const b = await handle.boundingBox();
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y, { steps: 4 });
    await page.mouse.move(x + dx, y, { steps: 4 });
    await page.mouse.up();
  };
  const key = (k) => page.keyboard.press(k);

  const a = await handle.evaluate((h) => ({ role: h.getAttribute('role'), orientation: h.getAttribute('aria-orientation'),
    controls: h.getAttribute('aria-controls'), tabIndex: h.tabIndex, label: h.getAttribute('aria-label') }));
  if (a.role !== 'separator' || a.orientation !== 'vertical' || a.controls !== 'panel' || a.tabIndex !== 0 || !a.label) {
    fail(`separator attributes: ${JSON.stringify(a)}`);
  }
  await handle.focus();
  await key('Enter');
  const start = await expectWidth(320, 'default');
  if (start.min !== 280 || start.max !== 560) fail(`limits at 1440 px: ${start.min}–${start.max}, expected 280–560`);
  if (start.stored !== null) fail(`Enter left a stored width: ${start.stored}`);

  await drag(-120);
  const dragged = await expectWidth(440, 'drag 120 px left');
  if (dragged.stored !== '440') fail(`stored after drag: ${dragged.stored}`);
  await drag(-800);
  await expectWidth(560, 'drag past the max');
  { // Escape during a drag puts the width back; nothing new is stored
    const b = await handle.boundingBox();
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100, y, { steps: 4 });
    await page.waitForFunction(() => document.querySelector('.panel-resizer').getAttribute('aria-valuenow') === '460', null, { timeout: 2000 })
      .catch(() => fail('mid-drag: the width did not follow the pointer to 460 px'));
    await expectWidth(460, 'mid-drag');
    await key('Escape');
    await page.mouse.up();
    const esc = await expectWidth(560, 'Escape during a drag');
    if (esc.stored !== '560') fail(`stored after Escape: ${esc.stored}`);
  }

  await handle.focus();
  await key('ArrowRight');
  await expectWidth(544, 'ArrowRight');
  await key('ArrowLeft');
  await expectWidth(560, 'ArrowLeft');
  await key('Home');
  await expectWidth(280, 'Home');
  await key('ArrowRight');
  await expectWidth(280, 'ArrowRight at the min');
  await key('End');
  const atMax = await expectWidth(560, 'End');
  if (atMax.stored !== '560') fail(`stored after End: ${atMax.stored}`);
  await shot('desktop-panel-560-light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('desktop-panel-560-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // the window narrows: 45% of the main area (1024 - 176 rail = 848 -> 381 px); the preference is kept
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(100);
  const narrow = await state();
  const cap = Math.floor(Math.min(560, narrow.main * 0.45, narrow.main - 420));
  if (narrow.max !== cap || Math.abs(narrow.width - cap) > 0.5) fail(`at 1024 px: panel ${narrow.width}, max ${narrow.max}, expected ${cap}`);
  if (narrow.work < 420) fail(`workspace ${narrow.work} px at 1024 px`);
  if (narrow.stored !== '560') fail(`window resize changed the stored width to ${narrow.stored}`);
  await shot('desktop-1024-panel-max');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(100);
  await expectWidth(560, 'back at 1440 px');

  await handle.focus();
  await key('Home');
  await key('Shift+ArrowLeft');
  await key('Shift+ArrowLeft');
  await expectWidth(408, 'Home + 2 x Shift+ArrowLeft');

  // a new tab: the first frame with the panel open already has the stored width
  const p2 = await context.newPage();
  watch(p2, 'playground (2nd tab)');
  await p2.setViewportSize({ width: 1440, height: 900 });
  await p2.addInitScript(() => {
    window.__panelFirstFrame = null;
    new MutationObserver((_, mo) => {
      const p = document.getElementById('panel');
      if (!p?.open) return;
      mo.disconnect();
      requestAnimationFrame(() => {
        window.__panelFirstFrame = { width: p.getBoundingClientRect().width, prop: document.documentElement.style.getPropertyValue('--inspector-width') };
      });
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['open'] });
  });
  await p2.goto(siteUrl, { waitUntil: 'load' });
  await p2.waitForFunction(() => window.__panelFirstFrame !== null, null, { timeout: 10_000 });
  const first = await p2.evaluate(() => window.__panelFirstFrame);
  await p2.close();
  if (first.prop !== '408px' || Math.abs(first.width - 408) > 0.5) fail(`new tab, first frame: panel ${first.width} px, --inspector-width "${first.prop}"`);

  await handle.dblclick();
  const reset = await expectWidth(320, 'double-click');
  if (reset.stored !== null) fail(`double-click left a stored width: ${reset.stored}`);
  if (before) await page.setViewportSize(before);
  return { limitsAt1440: [start.min, start.max], drag: 440, maxAt1024: narrow.max, workspaceAt1024: narrow.work, newTabFirstFrame: first.width };
}
