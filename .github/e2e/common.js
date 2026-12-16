// Tap!estra のテストで共通に使う動かし方
const { expect, freshGoto, safeEval } = require('./harness');
async function start(page, watch, url = '/') {
  await freshGoto(page, url);
  await expect(page).toHaveTitle(/Tap!estra/);
  await expect(page.locator('#startBtn')).toBeVisible({ timeout: 20000 });
  const n = await page.locator('#songList > *').count();
  if (!n) watch.add('曲の一覧が空', '曲をえらぶ一覧に1曲も出ていません');
}
// いま出ている画面（メニュー・演奏・結果・合奏の部屋・タペストリー）と開いている重ね表示
const where = page => page.evaluate(() => {
  const vis = id => { const e = document.getElementById(id); return e && !e.hidden && e.getBoundingClientRect().height > 0; };
  const s = ['menu', 'game', 'result', 'room', 'tapestry'].filter(vis);
  const d = [...document.querySelectorAll('dialog[open]')].map(e => e.id);
  if (vis('pauseDlg')) d.push('pauseDlg');
  return s.join(',') + (d.length ? '|' + d.join(',') : '');
});
async function toMenu(page) {
  // 開いている設定などを閉じ、タペストリーなら「メニューへもどる」を押してから、アプリのメニューへ戻る処理を呼ぶ
  await safeEval(page, () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); });
  const back = page.locator('#tpClose');
  if (await back.isVisible().catch(() => false)) await back.click({ timeout: 3000 }).catch(() => {});
  await safeEval(page, () => {
    try { if (typeof toMenu === 'function') toMenu(); } catch (e) {}
    const pd = document.getElementById('pauseDlg'); if (pd) pd.hidden = true;
    const m = document.getElementById('menu');
    if (m && m.hidden) { ['game', 'result', 'room', 'tapestry'].forEach(id => { const e = document.getElementById(id); if (e) e.hidden = true; }); m.hidden = false; }
  });
  await page.waitForTimeout(300);
}
// 演奏の画面で、左・中央・右をしばらく叩く
async function tapAround(page, ms = 4000) {
  const vp = page.viewportSize() || { width: 1280, height: 800 };
  const t0 = Date.now(); let k = 0;
  while (Date.now() - t0 < ms) {
    const x = Math.round(vp.width * [0.17, 0.5, 0.83][k % 3]), y = Math.round(vp.height * 0.75);
    await page.mouse.click(x, y).catch(() => {});
    k++; await page.waitForTimeout(120);
  }
  return k;
}
module.exports = { start, where, toMenu, tapAround };
