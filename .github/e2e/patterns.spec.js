// いろいろな画面の幅・入力・再読み込み・保存データで動かして、表示崩れや不具合の疑いを探す（Tap!estra）
// ここで見つけたことはテストの失敗にはせず、「見つかった点」として結果に載せる
const { test, checkLayout, shot, tryInputs, corruptStorage, note, freshGoto, VIEWPORTS } = require('./harness');
const { start, toMenu, tapAround } = require('./common');
test.use({ soft: true });

for (const vp of VIEWPORTS) {
  test.describe(`画面の幅：${vp.name}`, () => {
    test.use(vp.use);
    test(`表示の確認：Tap!estra・${vp.name}`, async ({ page, watch }) => {
      await start(page, watch);
      await checkLayout(page, `メニュー・${vp.name}`, { mobile: vp.mobile });
      await shot(page, `メニュー・${vp.name}`);
      await page.locator('#tpOpen').click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(800);
      await checkLayout(page, `タペストリー・${vp.name}`, { mobile: vp.mobile });
      await shot(page, `タペストリー・${vp.name}`);
      await toMenu(page);
      await page.locator('#setOpen').click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(400);
      await checkLayout(page, `設定・${vp.name}`, { mobile: vp.mobile });
      await shot(page, `設定・${vp.name}`);
      await toMenu(page);
      watch.st.action = '「スタート」を押した';
      await page.locator('#startBtn').click({ timeout: 4000 }).catch(() => {});
      await tapAround(page, 2500);
      await shot(page, `演奏中・${vp.name}`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      await checkLayout(page, `一時停止・${vp.name}`, { mobile: vp.mobile, root: '#pauseDlg' });
      await shot(page, `一時停止・${vp.name}`);
      await page.locator('#quitBtn').click({ timeout: 4000 }).catch(() => {});
    });
  });
}

test('入力の境界値：曲の検索', async ({ page, watch }) => {
  await start(page, watch);
  await tryInputs(page, watch, { name: '曲の検索', root: '#menu' });
});

test('再読み込み・保存データ', async ({ page, watch }) => {
  await start(page, watch);
  await page.locator('#startBtn').click(); await tapAround(page, 1500);
  watch.st.action = '演奏中に再読み込みした';
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(1500);
  if (!(await page.locator('#startBtn').isVisible().catch(() => false))) note('bug', '再読み込みでメニューが出ない', '演奏中に再読み込みすると、メニューが出ません', '再読み込み');
  watch.st.action = '保存データを壊して開き直した';
  const k = await corruptStorage(page);
  await freshGoto(page, '/'); await page.waitForTimeout(2000);
  const n = await page.locator('#songList > *').count().catch(() => 0);
  if (!n) note('bug', '保存データが壊れると開けない', `端末に残したデータ（${k} 件）が壊れていると、曲の一覧が出ません`, '保存データ');
  await shot(page, '保存データを壊したあと');
});
