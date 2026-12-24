const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
 try{
  for(const [width,height] of [[390,844],[320,568]]){
   const page=await browser.newPage({viewport:{width,height}});
   await page.addInitScript(()=>{
    if(self!==top)return;
    localStorage.setItem('water-ink','#00105c');
    localStorage.setItem('water-simulated-sky','0');
    localStorage.setItem('water-monthly-quota','8000');
    localStorage.setItem('water-demo-records',JSON.stringify([{id:1,amount:location.hash?100000:7760,time:new Date().toISOString()}]));
    window.WaterSensors={isAvailable:()=>true,setEnabled(){},isSkyAvailable:()=>false};
   });
   await page.goto(pathToFileURL(resolve('outputs/water-demo.html')).href);
   await page.frameLocator('#recordFrame').locator('#remainingBudget').waitFor({state:'attached'});
   const count=()=>page.evaluate(()=>{
    const pixels=document.querySelector('#water').getContext('2d').getImageData(0,0,innerWidth,innerHeight).data;
    let dark=0;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>200&&pixels[i]<5&&pixels[i+1]<24&&pixels[i+2]>80)dark++;
    return dark;
   });
   await page.waitForTimeout(900);
   const tilt=async angle=>{
    await page.evaluate(a=>dispatchEvent(new CustomEvent('watergravity',{detail:{x:Math.sin(a),y:Math.cos(a)}})),angle*Math.PI/180);
    await page.waitForTimeout(850);
   };
   const nearFull=await count()/(width*height);
   assert(nearFull>.95&&nearFull<.99,'Start near full: '+nearFull);
   await page.mouse.move(14,height*.23);await page.mouse.down();
   await page.mouse.move(14,height*.73,{steps:14});
   for(const angle of [35,-35]){
    await tilt(angle);
    const profile=await page.evaluate(()=>{
     const w=innerWidth,h=innerHeight;
     const data=document.querySelector('#water').getContext('2d').getImageData(0,0,w,h).data;
     return [.05,.25,.5,.75,.95].map(f=>{
      let y=0;while(y<h&&data[(y*w+Math.floor(f*w))*4+3]<128)y++;
      return y;
     });
    });
    console.log('Half drag',angle,profile);
    assert(Math.min(...profile)<height*.48&&Math.max(...profile)>height*.52,'Slope crosses the moving boundary');
    for(let i=1;i<profile.length;i++)assert(Math.sign(angle)*(profile[i-1]-profile[i])>width*.06,'No flat edge');
   }
   await page.mouse.up();await page.waitForTimeout(800);
   assert.equal(await count(),0);
   await page.evaluate(()=>{location.hash='full';location.reload();});
   await page.waitForLoadState('load');
   await page.frameLocator('#recordFrame').locator('#remainingBudget').waitFor({state:'attached'});
   await page.waitForTimeout(900);
   assert(await count()>width*height*.99,'Home should be full');
   await page.locator('#water').focus();await page.keyboard.press('ArrowDown');await page.waitForTimeout(800);
   for(const angle of [35,-35,90,150,0]){
    await tilt(angle);
    assert.equal(await count(),0,'Login must stay clear at '+angle+' degrees');
   }
   await page.evaluate(()=>waterBack());await page.waitForTimeout(800);
   assert(await count()>width*height*.95,'Home should return full');
   console.log('PASS full quota tilted login and return',width);
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
