import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';

async function main() {
  const outPath = path.join(process.cwd(), 'data', 'chart_names.json');
  const stagesPath = path.join(process.cwd(), 'data', 'chart_stages.json');

  const existingItems = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : [];
  const collected = new Map(existingItems.map((x) => [x.name, x]));
  const doneStages = new Set(fs.existsSync(stagesPath) ? JSON.parse(fs.readFileSync(stagesPath, 'utf8')) : []);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  console.log('Открываю https://adbloggers-landing.ktsprod.ru/ ...');
  await page.goto('https://adbloggers-landing.ktsprod.ru/', { waitUntil: 'networkidle', timeout: 60000 });

  const stageCount = await page.locator('button', { hasText: /#\d+/ }).count();
  console.log(`Найдено этапов на сайте: ${stageCount}, уже обработано: ${doneStages.size}`);

  let newStagesFound = 0;

  for (let s = 0; s < stageCount; s++) {
    const stageBtn = page.locator('button', { hasText: /#\d+/ }).nth(s);
    const btnText = await stageBtn.innerText();
    const match = btnText.match(/#\d+/);
    const stageId = match ? match[0] : `stage_${s + 1}`;

    if (doneStages.has(stageId)) {
      console.log(`Этап ${stageId} уже обработан — пропускаю.`);
      continue;
    }

    newStagesFound++;
    console.log(`Парсинг нового этапа ${stageId}...`);
    await stageBtn.evaluate((el) => el.click());
    await page.waitForTimeout(1000);

    for (const tabName of ['Сообщества', 'Профили']) {
      const tab = page.locator('button, [role="tab"]', { hasText: new RegExp(`^${tabName}$`) }).first();
      if (await tab.count()) {
        await tab.evaluate((el) => el.click());
        await page.waitForTimeout(800);
      }

      for (let i = 0; i < 150; i++) {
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

    doneStages.add(stageId);
    console.log(`Этап ${stageId} завершён: всего уникальных названий = ${collected.size}`);
  }

  await browser.close();

  if (newStagesFound > 0) {
    fs.writeFileSync(outPath, JSON.stringify([...collected.values()], null, 2), 'utf8');
    fs.writeFileSync(stagesPath, JSON.stringify([...doneStages], null, 2), 'utf8');
    console.log(`Сохранено новых этапов: ${newStagesFound}, всего названий: ${collected.size}`);
  } else {
    console.log('Новых этапов не появилось.');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
