// 用网页里的规则书生成 public/rulebook.pdf。先运行 npx vite preview --port 4179，再运行本脚本；需要 Playwright。
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`${process.argv[2] ?? 'http://localhost:4179/'}#rules`);
  await page.waitForSelector('.reader');
  await page.evaluate(() => { window.print = () => {}; document.querySelector('[data-act=print]').click(); document.title = '公园大作战 规则书'; });
  await page.pdf({ path: `${__dirname}/../public/rulebook.pdf`, preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
  await browser.close();
})();
