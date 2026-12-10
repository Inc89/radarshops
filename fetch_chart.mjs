import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  console.log('Открываю https://adbloggers-landing.ktsprod.ru/ ...');
  await page.goto('https://adbloggers-landing.ktsprod.ru/', { waitUntil: 'networkidle', timeout: 60000 });

  const collected = new Map();
  const stageCount = await page.locator('button', { hasText: /#\d+/ }).count();
  console.log(`Найдено этапов: ${stageCount}`);

  for (let s = 0; s < stageCount; s++) {
    const stageBtn = page.locator('button', { hasText: /#\d+/ }).nth(s);
    await stageBtn.evaluate((el) => el.click());
    await page.waitForTimeout(1000);

    for (const tabName of ['Сообщества', 'Профили']) {
      const tab = page.locator('button, [role="tab"]', { hasText: new RegExp(`^${tabName}$`) }).first();
      if (await tab.count()) {
        await tab.evaluate((el) => el.click());
        await page.waitForTimeout(800);
      }

      for (let i = 0; i < 100; i++) {
        const moreBtn = page.locator('button', { hasText: /^Показать ещё$/ }).first();
        if (!(await moreBtn.count()) || !(await moreBtn.isVisible())) break;
        await moreBtn.evaluate((el) => el.click());
        await page.waitForTimeout(400);
      }

      const names = await page.evaluate(() => {
        return [...document.querySelectorAll('td[class*="column-name"]')].map((td, idx) => ({
          name: td.innerText.trim(),
          pos: idx + 1,
        }));
      });

      for (const item of names) {
        if (item.name && !collected.has(item.name)) {
          collected.set(item.name, item);
        }
      }
    }
    console.log(`Этап ${s + 1}/${stageCount}: всего уникальных названий = ${collected.size}`);
  }

  await browser.close();
  const outPath = path.join(process.cwd(), 'data', 'chart_names.json');
  fs.writeFileSync(outPath, JSON.stringify([...collected.values()], null, 2), 'utf8');
  console.log(`Сохранено в ${outPath}: ${collected.size}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
