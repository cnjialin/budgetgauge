import {SkyGPUScene} from './sky-gpu-scene.js';
import {horizonToGalactic} from './sky-galaxy.js';
const $=id=>document.getElementById(id),views=[$('light'),$('view')];
let ctx;
const width=360,height=730,ratio=Math.min(2,devicePixelRatio||1);
for(const canvas of views){canvas.width=width*ratio;canvas.height=height*ratio;canvas.getContext('2d').scale(ratio,ratio)}
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b)),key='water-lens-lab-pair-v1';
const original={sphere:false,relative:false,range:100,power:100,core:42};
const compact={growth:100,sphere:true,relative:true,range:81,power:70,core:0};
const defaults={...compact,radius:73,sky:1,x:191,y:378};
let state={...defaults},off=false,animation=0,transientRadius=null;
try{Object.assign(state,JSON.parse(localStorage.getItem(key)))}catch{}
delete state.glow;
const rows=JSON.parse($('catalog').textContent).stars;
const time=Date.UTC(2026,0,1),location={lat:30,lon:120},gal=horizonToGalactic(time,30,120);
const points=[{x:0,y:height},{x:0,y:0},{x:width,y:0},{x:width,y:height}];
const dry=points.map(p=>({x:p.x,y:height+1+p.y}));
let gpu;
try{gpu=new SkyGPUScene();if(!gpu.hasStencil)throw Error('stencil')}catch(e){$('status').textContent='请在支持 WebGL 的浏览器中启用硬件加速后重新打开。';throw e}
function orientation(){
 const a=state.sky*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
 // Look along the galactic plane, with galactic north pointing up.
 return Array.from({length:9},(_,i)=>{
  const j=i-i%3;
  return [-s*gal[j]+c*gal[j+1],gal[j+2],-c*gal[j]-s*gal[j+1]][i%3];
 });
}
// The original 73px reference circle and smaller drops keep their old width.
function growthFactor(r){
 return 1+state.growth/100*Math.max(0,r/73-1);
}
function draw(){
 const r=transientRadius??state.radius,{x,y}=state;
 const spread=state.relative?growthFactor(r):1;
 const reach=(state.relative?r*spread:Math.min(5*r,width*.48))*state.range/100;

 const m=orientation();
 const lens={x,y,r,spread,strength:Math.min(1,r/6),stretch:1,angle:0,sphere:state.sphere,range:reach,power:state.power/100,core:state.core/100};
 for(const canvas of views){
 const light=canvas.id==='light';ctx=canvas.getContext('2d');
 ctx.fillStyle=light?'white':'#00105c';ctx.fillRect(0,0,width,height);
 gpu.draw(ctx,m,0,width,height,time,location,rows,true,true,null,null,light?dry:points,'#00105c',off?null:lens);
 $('info').textContent=gpu.cube?'天球缓存　6 × 768²　·　13.5 MiB':'屏幕采样';
 ctx.fillStyle=light?'#00105c':'white';ctx.font='16px system-ui';ctx.fillText('本月支出',28,42);ctx.font='31px system-ui';ctx.fillText('¥3,900.00',28,77);
 ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle='white';ctx.fill();
 if($('guide').checked&&!off){
  ctx.save();ctx.setLineDash([4,4]);ctx.strokeStyle=light?'#317bd3':'#84fff5';ctx.lineWidth=1;
  ctx.beginPath();ctx.arc(x,y,r+reach,0,Math.PI*2);ctx.stroke();ctx.restore();
 }
 }
 $('status').textContent=off?'透镜已关闭，保留圆形遮罩':('圆边向外 '+reach.toFixed(1)+' px　·　影响半径共 '+(r+reach).toFixed(1)+' px');
}
const fields=[
 ['range','影响范围',1,200,'%'],['growth','大圆额外增幅',0,200,'%'],['power','偏折强度',0,150,'%'],['core','开始衰减的位置',0,90,'%'],
 ['radius','圆形半径',4,230,' px'],['sky','银河方向',-180,180,'°']
];
for(const [id,name,min,max,unit] of fields){
 const label=document.createElement('label');
 label.innerHTML=name+'<output id="'+id+'Value"></output><input type="range" id="'+id+'" min="'+min+'" max="'+max+'">';
 $(id==='radius'||id==='sky'?'scene':'effects').append(label);
 $(id).oninput=()=>{if(id==='radius')stop();if(id!=='radius'&&id!=='sky')off=false;state[id]=+$(id).value;update()};
}
function update(){
 for(const [id,,min,max,unit] of fields){
  state[id]=clamp(state[id],min,max);$(id).value=state[id];$(id+'Value').textContent=state[id]+unit;
 }
 for(const [id,preset] of Object.entries({compact,original}))$(id).setAttribute('aria-pressed',!off&&Object.keys(preset).every(k=>state[k]===preset[k]));
 $('relative').checked=state.relative;
 $('growth').parentElement.style.display=state.relative?'block':'none';
 $('basis').textContent=state.relative?(state.growth?'半径超过 73 px 后加速':'等比例增长'):'沿用手机范围上限';
 $('sphere').setAttribute('aria-pressed',state.sphere);
 $('screen').setAttribute('aria-pressed',!state.sphere);
 $('off').setAttribute('aria-pressed',off);
 try{localStorage.setItem(key,JSON.stringify(state))}catch{}
 draw();
}
function stop(){cancelAnimationFrame(animation);animation=0;transientRadius=null;$('play').textContent='播放转场'}
$('play').onclick=()=>{
 if(animation){stop();draw();return}
 const start=performance.now(),max=Math.hypot(Math.max(state.x,width-state.x),Math.max(state.y,height-state.y))+3;
 $('play').textContent='停止播放';
 function tick(now){
  const t=(now-start)/3300;
  if(t>=1){stop();draw();return}
  transientRadius=4+(max-4)*Math.sin(Math.PI*t)**3;draw();animation=requestAnimationFrame(tick);
 }
 animation=requestAnimationFrame(tick);
};
$('guide').onchange=draw;
$('sphere').onclick=()=>{off=false;state.sphere=true;update()};
$('screen').onclick=()=>{off=false;state.sphere=false;update()};
$('relative').onchange=()=>{
 const r=transientRadius??state.radius,base=Math.min(5*r,width*.48);
 state.relative=$('relative').checked;
 state.range=Math.round(state.range*(state.relative?base/(r*growthFactor(r)):r*growthFactor(r)/base));update();
};
for(const [id,preset] of Object.entries({compact,original}))$(id).onclick=()=>{off=false;Object.assign(state,preset);update()};
$('off').onclick=()=>{off=!off;update()};
$('reset').onclick=()=>{stop();off=false;state={...defaults};$('guide').checked=false;update()};
$('copy').onclick=async()=>{
 const value=JSON.stringify({enabled:!off,...state});
 try{await navigator.clipboard.writeText(value);$('status').textContent='参数已复制，可以直接粘贴到聊天中。'}catch{prompt('复制以下参数',value)}
};
for(const canvas of views){
function move(e){
 const rect=canvas.getBoundingClientRect();
 state.x=clamp(Math.round((e.clientX-rect.left)*width/rect.width),0,width);
 state.y=clamp(Math.round((e.clientY-rect.top)*height/rect.height),0,height);update();
}
canvas.onpointerdown=e=>{stop();canvas.setPointerCapture(e.pointerId);move(e)};
canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))move(e)};
canvas.onwheel=e=>{e.preventDefault();stop();state.radius+=Math.sign(-e.deltaY)*2;update()};
}
update();
gpu.galaxy.image.addEventListener('load',draw);
gpu.canvas.addEventListener('webglcontextrestored',()=>window.location.reload());
