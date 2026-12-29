const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    const errors = [];
    page.setDefaultTimeout(4500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      window.WaterSensors={isAvailable:()=>false,readExpenseSms:id=>{
        window.waterExpenseSms(id,'ok',[{amount:'26.50',time:new Date(2024,2,15,8,32).getTime(),sender:'95566'}]);
      }};
    });
    await page.goto(pathToFileURL(resolve('outputs/water-demo.html')).href);
    const frame = page.frameLocator('#recordFrame');
    const el = selector => frame.locator(selector);
    const tap = selector => el(selector).tap();
    const sample = async (name,times) => {
      if(!process.env.SAMPLE) return;
      for (const time of times) {
        await el('body').evaluate((_,time)=>document.getAnimations().forEach(a=>{a.pause();a.currentTime=time;}),time);
        await page.screenshot({path:'outputs/'+name+time+'.png'});
      }
      await el('body').evaluate(()=>document.getAnimations().forEach(a=>a.play()));
    };
    await page.locator('#water').tap();
    await el('#readExpenseSms').waitFor();
    assert(await el('#quickExpenseContinueBtn').isDisabled());
    assert.equal(await el('#quickExpenseContinueBtn').evaluate(e=>getComputedStyle(e).opacity),'1');
    await tap('#readExpenseSms');
    await el('#remainingBudget').filter({hasText:'26.50'}).waitFor();
    assert(await el('#remainingBudget').evaluate(node=>node.childElementCount===0 &&
      node.getAnimations({subtree:true}).length===0),'SMS must fill the amount immediately');
    const controls = await el('.water-key-actions button').evaluateAll(buttons=>buttons.map(button=>{
      const {backgroundColor, border, color, opacity} = getComputedStyle(button);
      return {backgroundColor, border, color, opacity};
    }));
    assert.equal(controls[0].backgroundColor,'rgba(0, 0, 0, 0)');
    assert.deepEqual(controls[2],controls[0]);
    assert.equal(controls[1].backgroundColor,'rgb(255, 255, 255)');
    assert.equal(controls[1].opacity,'1');
    await tap('#quickExpenseContinueBtn');
    await sample('forward',[20,145,235,340,490]);
    await page.waitForTimeout(560);
    assert.equal(await el('.entry-motion-copy').count(),0);
    const date = el('#expenseDateTimeTrigger');
    const original = await date.textContent();
    assert.match(original,/08:32/);
    await date.tap();
    await tap('#dateTimeCancelBtn');
    assert.equal(await date.textContent(),original);
    await el('#categoryOptions button').first().tap();
    await page.waitForTimeout(500);
    const purpose = el('#expensePurposeInput');
    const prefix = await purpose.inputValue();
    assert(prefix.endsWith('/'));
    await purpose.tap({position:{x:12,y:15}});
    assert.equal(await purpose.evaluate(e=>e.selectionStart),prefix.length);
    await page.keyboard.insertText('午餐');
    const path = prefix+'午餐';
    assert.equal(await purpose.inputValue(),path);
    await purpose.tap({position:{x:12,y:15}});
    assert(await purpose.evaluate(e=>e.selectionStart < e.value.length));
    await purpose.blur();
    await tap('#expenseAmountInput');
    await sample('reverse',[20,145,270,430]);
    await page.waitForTimeout(600);
    assert.equal(await el('#remainingBudget').textContent(),'26.50');
    await tap('[data-amount-key="backspace"]');
    await tap('[data-amount-key="1"]');
    await tap('#quickExpenseContinueBtn');
    await page.waitForTimeout(570);
    assert.equal(await el('#expenseAmountInput').inputValue(),'26.51');
    assert.equal(await purpose.inputValue(),path);
    assert.equal(await date.textContent(),original);
    await page.emulateMedia({reducedMotion:'reduce'});
    await tap('#expenseAmountInput');
    await tap('[data-amount-key="backspace"]');
    await page.evaluate(()=>window.waterBack());
    assert.equal(await el('#expenseAmountInput').inputValue(),'26.51');
    assert.equal(await el('.entry-motion-copy').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS instant SMS, matching action buttons, date cancellation, edit and discard, retained category and reduced motion');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
