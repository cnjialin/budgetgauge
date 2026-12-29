const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  try {
    for (const [width, height] of [[360, 780], [320, 568]]) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => {
        window.WaterSensors = { isAvailable: () => false, readExpenseSms: (id, list) => {window.requestId = id; window.readList = list;} };
      });
      await page.goto(pathToFileURL(resolve('outputs/water-demo.html')).href);
      assert.equal(await page.locator('#smsReminderPreview').count(), 0);
      await page.locator('#water').tap();
      const frame = page.frameLocator('#recordFrame');
      const toggle = frame.locator('#toggleSmsList');
      const sms = frame.locator('#readExpenseSms');
      const next = frame.locator('#quickExpenseContinueBtn');
      const status = frame.locator('#expenseSmsStatus');
      const amount = frame.locator('#remainingBudget');
      await sms.waitFor();
      for (const [button, key] of [[toggle, '.'], [sms, '0'], [next, 'backspace']]) {
        const a = await button.boundingBox();
        const b = await frame.locator('[data-amount-key="' + key + '"]').boundingBox();
        assert(Math.abs(a.x - b.x) < 1 && Math.abs(a.width - b.width) < 1);
        assert(a.y + a.height <= height);
      }
      const time = new Date(2024, 2, 15, 8, 32, 12).getTime();
      const request = async () => {
        await page.evaluate(() => window.requestId = null);
        await sms.tap();
        await page.waitForFunction(() => window.requestId);
      };
      const reply = async status => {
        await page.evaluate(([status,time]) => window.waterExpenseSms(window.requestId, status, [{amount:'4.00',sender:'95566',time}]), [status,time]);
        await page.waitForFunction(() => !document.querySelector('#recordFrame').contentDocument.querySelector('#readExpenseSms').disabled);
      };
      await request();
      assert.equal(await sms.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
      await frame.locator('[data-amount-key="7"]').tap();
      assert.equal(await sms.getAttribute('aria-pressed'),'false');
      await reply('ok');
      await page.waitForTimeout(100);
      assert.equal(await amount.textContent(),'7');
      await request();
      await reply('missing');
      assert.match(await status.textContent(), /未找到/);
      assert.equal(await amount.textContent(),'7');
      await request();
      await reply('ok');
      assert.equal(await amount.textContent(),'4.00');
      assert.match(await status.textContent(), /95566.*08:32/);
      assert((await status.boundingBox()).y + (await status.boundingBox()).height < (await frame.locator('.water-key-grid').boundingBox()).y);
      await page.screenshot({path:'outputs/sms-entry-'+width+'.png'});
      assert.equal(await page.evaluate(() => localStorage.getItem('water-demo-records')),null);
      const openList = async () => {
        await page.evaluate(() => window.requestId = null);
        await toggle.tap();
        await page.waitForFunction(() => window.requestId && window.readList);
        await page.evaluate(() => {
          const now = new Date().setHours(8,32,0,0);
          const items = Array.from({length:20}, (_,i) => ({
            amount:['4.00','26.50','12.80','6.00','89.00'][i] || '9.50',
            time:now - i * 36000000, sender:'95566'
          }));
          window.waterExpenseSms(window.requestId,'ok',items);
        });
        await page.waitForTimeout(500);
      };
      const rows = frame.locator('.sms-expense-row');
      await openList();
      assert.equal(await rows.count(),20);
      assert.equal(await sms.getAttribute('aria-pressed'),'false');
      assert.equal(await amount.textContent(),'4.00');
      await rows.nth(1).tap();
      assert.equal(await amount.textContent(),'26.50');
      assert.equal(await rows.nth(1).getAttribute('aria-pressed'),'true');
      await page.screenshot({path:'outputs/sms-list-'+width+'.png'});
      await rows.last().tap();
      assert.equal(await amount.textContent(),'9.50');
      await page.evaluate(()=>window.waterBack());
      await page.waitForTimeout(500);
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      assert.equal(await amount.textContent(),'9.50');
      await openList();
      await toggle.tap();
      await page.waitForTimeout(500);
      assert.equal(await amount.textContent(),'9.50');
      await openList();
      await rows.nth(1).tap();
      const chosenTime = await page.evaluate(()=>new Date().setHours(8,32,0,0) - 36000000);
      await next.tap();
      await page.waitForTimeout(750);
      assert.match(await frame.locator('#expenseDateTimeTrigger').textContent(),/22:32/);
      await frame.locator('#confirmExpenseBtn').tap();
      await page.locator('#recordFrame').waitFor({state:'hidden'});
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('water-demo-records')));
      assert.equal(saved.length,1);
      assert.equal(saved[0].amount,26.5);
      assert.equal(Date.parse(saved[0].time),chosenTime);
      await page.waitForTimeout(700);
      await page.locator('#water').tap();
      await openList();
      assert.match(await rows.nth(1).textContent(), /可能已记账/);
      await rows.nth(1).tap();
      assert.match(await status.textContent(), /可能已记账/);
      // A reminder arriving during a draft must carry its own amount and time.
      await page.evaluate(time => window.waterOpenSmsExpense('38.20', time), time);
      assert.equal(await amount.textContent(), '26.50');
      await toggle.tap();
      await frame.locator('#waterQuickCancel').tap();
      await frame.locator('#confirmExpenseBtn').waitFor({state:'visible'});
      await page.waitForTimeout(650);
      assert.match(await frame.locator('#expenseDateTimeTrigger').textContent(), /08:32/);
      await frame.locator('#confirmExpenseBtn').tap();
      await page.locator('#recordFrame').waitFor({state:'hidden'});
      const reminder = await page.evaluate(() => JSON.parse(localStorage.getItem('water-demo-records')).find(row => row.amount === 38.2));
      assert.equal(Date.parse(reminder.time), time);
      await page.evaluate(() => window.waterOpenSmsExpense('5.00', 0));
      await frame.locator('#confirmExpenseBtn').waitFor({state:'visible'});
      await page.waitForFunction(() => document.querySelector('#recordFrame').contentDocument.querySelector('#expenseAmountInput').value === '5');
      assert.match(await frame.locator('#expenseDateTimeTrigger').textContent(), /今天/);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('PASS SMS entry, time, duplicate warning and keypad alignment',width);
    }
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
