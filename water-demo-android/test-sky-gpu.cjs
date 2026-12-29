const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const {build}=require('esbuild');
const fs=require('fs');const assert=require('assert/strict');
(async()=>{
 const bundle=await build({entryPoints:['sky-gpu-scene.js'],bundle:true,write:false,format:'iife',globalName:'GPUScene'});
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
  const source=fs.readFileSync('outputs/water-demo.html','utf8');const texture=source.match(/<script id="galaxyTexture"[^>]*>[\s\S]*?<\/script>/)[0];
  await page.setContent(texture);
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const result=await page.evaluate(async()=>{
   const time=Date.UTC(2000,0,1,12),location={lat:0,lon:79.53938163},m=[1,0,0,0,-1,0,0,0,-1];
   const scene=new GPUScene.SkyGPUScene();let uploads=0,draws=[],composites=0;
   const gl=scene.gl,bufferData=gl.bufferData.bind(gl),drawArrays=gl.drawArrays.bind(gl);
   gl.bufferData=(...args)=>{uploads++;return bufferData(...args);};gl.drawArrays=(...args)=>{draws.push(args);return drawArrays(...args);};
   const output=document.createElement('canvas');output.width=390;output.height=844;const ctx=output.getContext('2d');
   const drawImage=ctx.drawImage.bind(ctx);ctx.drawImage=(...args)=>{composites++;return drawImage(...args);};
   const rows=[[0,0,-1,'',0,0]];
   scene.draw(ctx,m,0,390,844,time,location,rows,true,false,null);
   const star=Array.from(ctx.getImageData(195,422,1,1).data),firstUploads=uploads;
   for(let i=0;i<12;i++){ctx.clearRect(0,0,390,844);scene.draw(ctx,m,0,390,844,time+i*16,location,rows,true,false,null);}
   const stableUploads=uploads===firstUploads;
   const solar={bodies:[{body:'Sun',distance:1,magnitude:-26,phase:1},{body:'Moon',distance:384400/149597870.7,magnitude:-10,phase:.5}],vectors:[[1,0,0],[0,0,1]]};
   ctx.clearRect(0,0,390,844);scene.draw(ctx,m,0,390,844,time,location,rows,false,false,solar);
   const left=ctx.getImageData(185,422,1,1).data[3],right=ctx.getImageData(205,422,1,1).data[3];
   scene.draw(ctx,m,0,390,844,time,location,rows,true,true,solar);
   await new Promise((resolve,reject)=>{if(scene.galaxy.ready)return resolve();const poll=setInterval(()=>{if(scene.galaxy.ready){clearInterval(poll);clearTimeout(timeout);resolve();}},20);const timeout=setTimeout(()=>{clearInterval(poll);reject(Error('Galaxy upload timeout'));},5000);});
   draws=[];const before=composites;ctx.clearRect(0,0,390,844);
   scene.draw(ctx,m,0,390,844,time,location,rows,true,true,solar);
   const allComposites=composites-before,error=gl.getError(),sameContext=scene.stars.gl===gl&&scene.galaxy.gl===gl&&scene.solar.gl===gl;
   const galaxySize=[scene.galaxy.targetWidth,scene.galaxy.targetHeight];
   document.body.append(output);output.style.width='390px';output.style.height='844px';document.body.style.margin='0';document.body.style.background='#00105c';
   const passes=draws.map(d=>[d[0],d[2]]);
   const water=[{x:0,y:1688},{x:0,y:422},{x:390,y:422},{x:390,y:1688}];
   draws=[];const beforeMasked=composites;ctx.clearRect(0,0,390,844);
   scene.draw(ctx,m,0,390,844,time,location,rows,true,false,null,null,water,'#00105c');
   const outside=Array.from(ctx.getImageData(195,420,1,1).data),inside=Array.from(ctx.getImageData(195,423,1,1).data);
   const maskedComposites=composites-beforeMasked,maskedStarDraws=draws.filter(d=>d[0]===gl.POINTS).length,maskError=gl.getError();
   ctx.clearRect(0,0,390,844);scene.draw(ctx,m,0,390,844,time,location,rows,true,false,null,null,water,'#854536');
   const brown=Array.from(ctx.getImageData(195,420,1,1).data);
   draws=[];
   const raised=water.map(p=>({x:p.x,y:p.y-100}));
   ctx.clearRect(0,0,390,844);
   if(!scene.reuseSky(ctx,390,844,raised,'#00105c')||draws.some(d=>d[0]===gl.POINTS))throw Error('Expected cached sky');
   const pixel=Array.from(ctx.getImageData(195,420,1,1).data);
   ctx.clearRect(0,0,390,844);
   scene.draw(ctx,m,0,390,844,time,location,rows,true,false,null,null,raised,'#00105c');
   if(pixel.some((v,i)=>v!==ctx.getImageData(195,420,1,1).data[i])||scene.reuseSky(ctx,390,800,raised,'#00105c'))throw Error('Incorrect water mask or stale size');
   const extension=gl.getExtension('WEBGL_lose_context');
   const eventOnce=name=>new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error(name+' timeout')),5000);scene.canvas.addEventListener(name,()=>{clearTimeout(timeout);resolve();},{once:true});});
   const lost=eventOnce('webglcontextlost');extension.loseContext();await lost;
   const suspended=scene.draw(ctx,m,0,390,844,time,location,rows,true,true,solar)===false;
   await new Promise(resolve=>setTimeout(resolve,100));
   const restored=eventOnce('webglcontextrestored');extension.restoreContext();await restored;
   const recoveryDraw=scene.draw(ctx,m,0,390,844,time,location,rows,true,true,solar),recoveryError=gl.getError();
   const recovered=recoveryDraw&&recoveryError===0;
   scene.dispose();
   return {star,stableUploads,left,right,allComposites,error,sameContext,galaxySize,passes,suspended,recovered,recoveryDraw,recoveryError,outside,inside,brown,maskedComposites,maskedStarDraws,maskError};
  });
  assert(result.star[3]>200&&result.star[0]>150,'GPU projects known zenith star to correct centre pixel');
  assert(result.stableUploads,'Catalogue uploaded once, not per frame');
  assert(result.left<40&&result.right>200,'GPU quarter Moon keeps correct illuminated side');
  assert.equal(result.allComposites,1,'All celestial layers composite into water once');
  assert(result.sameContext,'All layers share one WebGL context');assert.equal(result.error,0,'No WebGL errors');
  assert(Math.max(...result.galaxySize)<=512,'Galaxy retains low-resolution render target');
  assert.equal(result.passes.filter(p=>p[0]===0).length,2,'One batched point draw for stars and one for solar bodies');
  assert(result.suspended&&result.recovered,'Shared GPU context recovers after loss: '+JSON.stringify(result));
  assert(result.outside[0]<3&&Math.abs(result.outside[1]-16)<3&&Math.abs(result.outside[2]-92)<3&&result.outside[3]>50,'Outside star is navy with preserved alpha: '+result.outside);
  assert(result.inside[0]>200&&result.inside[3]>50,'Inside star retains original color');
  assert(Math.abs(result.brown[0]-133)<3&&Math.abs(result.brown[1]-69)<3&&Math.abs(result.brown[2]-54)<3,'Outside color follows current theme');
  assert.equal(result.maskedComposites,1,'Masked sky composites into water once');assert.equal(result.maskedStarDraws,1,'Stars draw once for inside and outside');assert.equal(result.maskError,0);
  // Place each disc across the outer lens blend. A mismatched cube focal
  // length used to produce a sudden shelf below the Sun's equator.
  const widths=await page.evaluate(()=>{
   let scene=new GPUScene.SkyGPUScene();const w=360,h=730,r=250/3;
   const canvas=document.createElement('canvas');canvas.width=2*w;canvas.height=2*h;
   const ctx=canvas.getContext('2d');ctx.scale(2,2);
   const full=[{x:0,y:h},{x:0,y:0},{x:w,y:0},{x:w,y:h}];
   const f=w/(2*Math.tan(55*Math.PI/360)),time=Date.UTC(2026,0,1);
   const lens={x:175,y:1421/3,r,spread:r/73,strength:1,stretch:1,angle:0,range:.81*r*r/73,power:.7,core:0};
   const results=[];
   for(const [body,y,distance] of [['Sun',322,.984],['Moon',322,384400/149597870.7],['Venus',328,.984]]){
    const ray=[(646/3-w/2)/f,(h/2-y)/f,-1],length=Math.hypot(...ray);
    const solar={bodies:[{body,distance,phase:1,magnitude:-4}],vectors:[ray.map(v=>v/length)]};
    const measure=sphere=>{
     ctx.clearRect(0,0,w,h);
     scene.draw(ctx,[1,0,0,0,1,0,0,0,1],0,w,h,time,{lat:30,lon:120},[],false,false,solar,null,full,'#00105c',{...lens,sphere});
     const pixels=ctx.getImageData(300,630,260,70).data;
     let widest=0;
     for(let j=0;j<70;j++){
      let count=0;
      for(let i=0;i<260;i++)if(pixels[4*(j*260+i)+3]>128)count++;
      widest=Math.max(widest,count/2);
     }
     return widest;
    };
    const screen=measure(false),cube=measure(true);
    if(!scene.cube||scene.gl.getError())throw Error('Missing sky cube');
    results.push({body,screen,cube});
    scene.dispose();
    if(body!=='Venus')scene=new GPUScene.SkyGPUScene();
   }
   return results;
  });
  for(const {body,screen,cube} of widths)assert(screen>0&&Math.abs(screen-cube)<=1.5,body+' lens width mismatch '+screen+' vs '+cube);
  await page.screenshot({path:'outputs/sky-gpu-preview.png'});
  console.log('PASS: GPU star projection, static upload, Moon phase, shared context, one composite, low-resolution galaxy and clean GL');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
