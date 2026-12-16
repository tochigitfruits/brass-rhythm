// 公開中のページ（GitHub Pages）を開いて確かめる（合奏サーバーへの通信は止めている）
const { test, expect, checkServedFiles } = require('./harness');
const { start, tapAround } = require('./common');
const ROOT = require('path').resolve(__dirname, '..', '..');
test.use({ siteOrigin: 'https://tochigitfruits.github.io' });

test('公開ページ：Tap!estra', async ({ page, watch }) => {
  await start(page, watch, 'https://tochigitfruits.github.io/brass-rhythm/');
  await checkServedFiles(page, watch, ROOT);
  watch.st.action = '「スタート」を押した';
  await page.locator('#startBtn').click();
  await expect(page.locator('#game')).toBeVisible();
  await tapAround(page, 3000);
});
