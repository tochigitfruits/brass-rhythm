// Tap!estra（index.html 1ファイル）をリポジトリの中身で開いて、メニュー・演奏・一時停止・タペストリー・設定を確かめる
// 合奏サーバー（Cloudflare Workers）への通信はテストでは止めている（書き込みをしないため）
const { test, expect, explore, safeEval } = require('./harness');
const { start, where, toMenu, tapAround } = require('./common');

test('起動・メニュー', async ({ page, watch }) => {
  await start(page, watch);
  await expect(page.locator('#partList > *').first()).toBeVisible();
  await expect(page.locator('#levelList > *').first()).toBeVisible();
});

test('メニューの部品を順に押す', async ({ page, watch }) => {
  await start(page, watch);
  const key = await where(page);
  await explore(page, watch, {
    name: 'メニュー', maxClicks: 60, maxRestores: 30,
    root: '#menu',
    skip: ['#ensOpen', '#reloadBtn', '#startBtn', '#demoBtn', '#songList > *:nth-child(n+4)'],
    stateKey: where,
    restore: async pg => { await toMenu(pg); },
  });
  expect(key).toContain('menu');
});

test('おてほん（自動演奏）・一時停止・メニューへ', async ({ page, watch }) => {
  await start(page, watch);
  watch.st.action = '「おてほんを1回聞く」を押した';
  await page.locator('#demoBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await page.waitForTimeout(6000);
  watch.st.action = '一時停止を押した';
  await page.locator('#pauseBtn').click({ timeout: 3000 }).catch(() => page.keyboard.press('Escape'));
  await expect(page.locator('#pauseDlg')).toBeVisible();
  watch.st.action = '「つづける」を押した';
  await page.locator('#resumeBtn').click();
  await page.waitForTimeout(2000);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  watch.st.action = '「メニューへもどる」を押した';
  await page.locator('#quitBtn').click({ timeout: 4000 }).catch(() => {});
  await expect(page.locator('#menu')).toBeVisible();
});

test('演奏する（叩く）・やりなおし', async ({ page, watch }) => {
  await start(page, watch);
  watch.st.action = '「スタート」を押した';
  await page.locator('#startBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  watch.st.action = '画面の左・中央・右を叩いた';
  const n = await tapAround(page, 6000);
  test.info().annotations.push({ type: '押した数', description: `演奏中に叩いた回数：${n}` });
  for (const k of ['a', 's', 'd', 'ArrowLeft', 'ArrowDown', 'ArrowRight']) { await page.keyboard.press(k); await page.waitForTimeout(80); }
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  watch.st.action = '「最初からやりなおす」を押した';
  await page.locator('#retryBtn').click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(2000);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.locator('#quitBtn').click({ timeout: 4000 }).catch(() => {});
  await expect(page.locator('#menu')).toBeVisible();
});

test('タペストリー・設定', async ({ page, watch }) => {
  await start(page, watch);
  watch.st.action = '「タペストリー」を開いた';
  await page.locator('#tpOpen').click({ timeout: 8000 });
  await page.waitForTimeout(800);
  await explore(page, watch, { name: 'タペストリー', maxClicks: 20, stateKey: where, restore: async pg => { await toMenu(pg); await pg.locator('#tpOpen').click({ timeout: 4000 }).catch(() => {}); await pg.waitForTimeout(500); } });
  await toMenu(page);
  watch.st.action = '「設定」を開いた';
  await page.locator('#setOpen').click({ timeout: 8000 });
  await page.waitForTimeout(400);
  await explore(page, watch, { name: '設定', maxClicks: 25, skip: ['#reloadBtn'], dialogs: false, root: '#setDlg', stateKey: where, restore: async pg => { await toMenu(pg); await pg.locator('#setOpen').click({ timeout: 4000 }).catch(() => {}); await pg.waitForTimeout(300); } });
  await toMenu(page);
});
