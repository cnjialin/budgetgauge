const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
 try{
  for(const [width,height] of [[390,844],[320,568]]){
   const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
   page.setDefaultTimeout(6000);
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('https://**/*',r=>r.abort());
   await page.addInitScript(()=>{
    if(self!==top)return;
    localStorage.setItem('water-ink','#00105c');
    let status='on';
    window.statusReads=0;
    window.WaterSensors={
     isAvailable:()=>false,getAppVersion:()=>'2.1.6',getSmsReminderStatus:()=>{window.statusReads++;return status;},
     getSmsRule:()=>JSON.stringify({senders:['10086'],groups:[['消费','1234']]}),
     setSmsReminderEnabled:value=>{status=value?'on':'off';dispatchEvent(new Event('watersmsstatus'));},
     saveSmsRule:rule=>{window.testRule=JSON.parse(rule);return true;}
    };
   });
   await page.goto(pathToFileURL(resolve('outputs/water-demo.html')).href);
   const menu=page.locator('#settingsPage');
   assert(await menu.evaluate(el=>el.inert && el.getAttribute('aria-hidden')==='true' &&
     el.getBoundingClientRect().top>=innerHeight && getComputedStyle(el).pointerEvents==='none'));
   assert.equal(await page.locator('#quotaSummary').textContent(),'¥8,000');
   assert.equal(await page.locator('#smsSummary').textContent(),'已开启');
   await page.evaluate(()=>window.statusReads=0);
   await page.locator('#water').press('ArrowUp');
   await page.waitForFunction(()=>document.querySelector('#settingsPage').style.transform==='translateY(0%)');
   assert.equal(await page.evaluate(()=>window.statusReads),0);
   const check=async(name,id)=>{
    assert(await page.locator(id).evaluate(el=>el.scrollWidth<=el.clientWidth),name+' horizontal overflow');
    if(process.env.SHOTS)await page.screenshot({path:'outputs/settings-'+name+'-'+width+'.png'});
   };
   await check('menu','#settingsPage');
   assert.equal(await page.locator('#inkSummary').textContent(),'藏蓝');
   for(const key of ['categories','colors','sky','quota','sms','update']){
    const id=key==='sms'?'#smsRulePage':'#settingsDetailPage';
    await page.locator('[data-settings-page='+key+']').tap();
    await page.waitForFunction(()=>!window.WaterMotion.settingsDetailInFlight);
    await check(key,id);
    if(key==='categories'){
     const first=page.locator('#inlineCategories details').first();
     await first.locator('summary').first().tap();
     assert(await first.locator('.category-edits').last().isVisible());
     assert.equal(+await first.locator('small').first().textContent(),await first.locator(':scope > .inline-category-children > details').count());
    }
    if(key==='colors'){
     await page.getByRole('radio',{name:'墨绿'}).tap();
     assert.equal(await page.locator('#inkSummary').textContent(),'墨绿');
     await page.getByRole('radio',{name:'藏蓝'}).tap();
    }
    if(key==='sky'){
     await page.locator('#simulatedSkyToggle').uncheck();
     assert.equal(await page.locator('#skySummary').textContent(),'已关闭');
     await page.locator('#simulatedSkyToggle').check();
    }
    if(key==='quota'){
     await page.locator('#monthlyQuota').fill('1234.56');
     await page.locator('#saveQuota').tap();
     assert.equal(await page.locator('#quotaSummary').textContent(),'¥1,234.56');
    }else if(key==='sms'){
     assert(await page.locator('#smsRuleForm').isHidden());
     await page.locator('#smsReminderToggle').uncheck();
     assert.equal(await page.locator('#smsSummary').textContent(),'已关闭');
     await page.locator('#smsRuleAddGroup').tap();
     await page.locator('#smsRuleInput').fill('付款');
     await page.locator('#smsRuleForm button[type=submit]').tap();
     assert(await page.locator('#smsRuleForm').isHidden());
     await page.locator('#saveSmsRule').tap();
     assert.deepEqual(await page.evaluate(()=>window.testRule.groups),[['消费','1234'],['付款']]);
    }else await page.evaluate(()=>waterBack());
    await page.locator(id).waitFor({state:'hidden'});
   }
   await page.evaluate(()=>waterBack());
   await page.waitForFunction(()=>document.querySelector('#settingsPage').style.transform==='translateY(100%)');
   await page.locator('#water').tap();
   const frame=page.frameLocator('#recordFrame');
   await frame.locator('#quickExpenseContinueBtn').waitFor();
   for(const id of ['#readExpenseSms','#toggleSmsList']){
    assert(await frame.locator(id).isHidden());
    await frame.locator(id).evaluate(button=>button.click());
   }
   await frame.locator('[data-amount-key="7"]').tap();
   assert.equal(await frame.locator('#remainingBudget').textContent(),'7');
   await page.evaluate(()=>{WaterSensors.getSmsReminderStatus=()=>'revoking';dispatchEvent(new Event('watersmsstatus'));});
   assert(await page.locator('#smsReminderToggle').isDisabled());
   assert(!await page.locator('#smsReminderToggle').isChecked());
   assert.match(await page.locator('#smsReminderStatus').textContent(),/收回短信权限/);
   assert(await frame.locator('#readExpenseSms').isHidden());
   assert.deepEqual(errors,[]);
   console.log('PASS settings, summaries and nested controls',width);
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
