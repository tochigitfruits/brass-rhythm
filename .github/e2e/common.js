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
  const s = ['menu', 'game', 'result', 'room'].filter(vis);
  const tp = [...document.querySelectorAll('[id^="tp"]')].some(e => e.id !== 'tpOpen' && e.id !== 'tpDot' && e.matches('section, main, div.screen') && !e.hidden && e.getBoundingClientRect().height > 0);
  const d = [...document.querySelectorAll('dialog[open]')].map(e => e.id);
  return s.join(',') + (tp ? '+tp' : '') + (d.length ? '|' + d.join(',') : '');
});
async function toMenu(page) {
  await safeEval(page, () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); if (typeof toMenu === 'function') toMenu(); });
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
