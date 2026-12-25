// Presentation only: never writes ledger data or intercepts the app's gestures.
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const running = new Map();
const morphEase = 'cubic-bezier(.42,0,.25,1)';
const ease = 'cubic-bezier(.22,1,.36,1)';
function motion(node, frames, options = {}) {
  if (!node || reduce.matches || document.hidden) return;
  running.get(node)?.cancel();
  const animation = node.animate(frames, { duration: 420, easing: ease, fill: 'backwards', ...options });
  running.set(node, animation);
  const finish = () => { if (running.get(node) === animation) running.delete(node); };
  animation.onfinish = finish;
  animation.oncancel = finish;
  return animation;
}
function stop() { for (const animation of running.values()) animation.cancel(); running.clear(); }
reduce.addEventListener('change', () => { if (reduce.matches) stop(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

// Keep the backdrop at full width and collapse the entire header, including
// its whitespace. Scaling the text alone leaves a large empty header behind.
function maskHeadingContent(page,shell){
  const edge=shell.getBoundingClientRect().bottom;
  for(const section of page.querySelectorAll(':scope > .settings-section,:scope > #accountContent')){
    const rect=section.getBoundingClientRect();
    const hidden=Math.max(0,Math.min(rect.height,edge-rect.top));
    section.style.clipPath=hidden?`inset(${hidden/(Number(getComputedStyle(section).scale)||1)}px 0 0 0)`:'none';
  }
}
function scrollTitle(scroller, title, back) {
  if (!scroller || !title) return;
  const shell=document.createElement('div');
  shell.className='water-scroll-heading';
  const slot=document.createElement('div');
  slot.className='water-heading-title-slot';
  title.before(shell);shell.append(slot);slot.append(title);
  if(back)shell.append(back);
  const isHistory=scroller.id==='historyMonthList';
  if(isHistory){
    document.querySelector('#historyModal').classList.add('water-collapsing-page');
  }else scroller.classList.add('water-collapsing-page');
  let frame = 0,previousProgress=0;
  const paint = () => {
    frame = 0;
    let p = reduce.matches ? 0 : Math.min(1, Math.max(0, scroller.scrollTop) / 96);
    if(isHistory&&scroller.querySelector('.is-expanded')&&!reduce.matches)p=Math.max(previousProgress,p);
    previousProgress=p;
    shell.style.setProperty('--heading-progress',String(p));
    title.style.scale=String(1-.23*p);
    if(isHistory){
      document.querySelector('#historyPagerViewport').style.marginTop=`${20-8*p}px`;
      parent.postMessage({channel:'water-motion',action:'history-scroll',progress:p},'*');
    }else {
      fadeBack(back,p);
      maskHeadingContent(scroller,shell);
    }
  };
  scroller.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(paint); }, { passive: true });
  reduce.addEventListener('change', paint);
  addEventListener('resize',paint);
  paint();
  return paint;
}

function fadeBack(button,progress){
  if(!button)return;
  button.style.opacity=String(Math.max(0,1-progress*2));
  button.style.visibility=progress>=.5?'hidden':'';
  button.style.pointerEvents=progress>=.5?'none':'';
}
window.addEventListener('message',event=>{
  if(event.source!==document.querySelector('#sideFrame')?.contentWindow||event.data?.channel!=='water-motion'||event.data.action!=='history-scroll')return;
  fadeBack(document.querySelector('#sideBack'),Math.max(0,Math.min(1,Number(event.data.progress)||0)));
});
const sidePage=document.querySelector('#sidePage');
if(sidePage)new MutationObserver(()=>{
  if(sidePage.getAttribute('aria-hidden')==='true')fadeBack(document.querySelector('#sideBack'),0);
}).observe(sidePage,{attributes:true,attributeFilter:['aria-hidden']});

const history = document.querySelector('#historyMonthList');
if (history && document.body.classList.contains('water-record-view')) {
  const title = document.querySelector('#historyModalTitle');
  const paintHistoryHeading=scrollTitle(history, title);
  const seen = new Set();
  let armed = false;
  let historyEpoch=0,historyBusy=false,overviewScroll=0,closePromise=null;
  const slideDayIn=(row,index)=>{
    return motion(row,
      [{opacity:0,translate:'-56px 0'},{opacity:1,translate:'0 0'}],
      {duration:420,delay:Math.min(index*60,360)});
  };
  const revealRow=(row,index)=>{
    if(seen.has(row.dataset.dateKey)){row.classList.remove('history-row-pending');return;}
    seen.add(row.dataset.dateKey);
    if(!history.querySelector('.is-expanded'))slideDayIn(row,index);
    row.classList.remove('history-row-pending');
  };
  const observer = new IntersectionObserver(entries => {
    let sequence = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting || !armed) continue;
      const row = entry.target;
      observer.unobserve(row);
      revealRow(row,sequence++);
    }
  }, { root: history, threshold: .05 });
  const observeRows = () => {
    observer.disconnect();
    if (!armed || historyBusy) return;
    const viewport=history.getBoundingClientRect();
    let index=0;
    history.querySelectorAll('.history-item-month:not(.is-collapsed-sibling)').forEach(row => {
      const bounds=row.getBoundingClientRect();
      if(bounds.bottom>viewport.top&&bounds.top<viewport.bottom)revealRow(row,index++);
      else {
        if(!seen.has(row.dataset.dateKey)&&!reduce.matches)row.classList.add('history-row-pending');
        observer.observe(row);
      }
    });
  };
  // A fully clipped row has no IntersectionObserver intersection. Geometry
  // checks on scroll reveal it before paint, including programmatic scrolling.
  let rowScrollFrame=0;
  history.addEventListener('scroll',()=>{
    if(!rowScrollFrame)rowScrollFrame=requestAnimationFrame(()=>{rowScrollFrame=0;observeRows();});
  },{passive:true});
  reduce.addEventListener('change',()=>{
    if(reduce.matches)history.querySelectorAll('.history-row-pending').forEach(row=>row.classList.remove('history-row-pending'));
    observeRows();
  });
  new MutationObserver(observeRows).observe(history, { childList: true });
  const visibleInList=node=>{
    const rect=node.getBoundingClientRect(),view=history.getBoundingClientRect();
    return rect.height>0&&rect.bottom>view.top&&rect.top<view.bottom;
  };
  const awaitMotion=animations=>Promise.all(animations.filter(Boolean).map(a=>a.finished.catch(()=>{})));
  // Keep only visible outgoing cards as a temporary visual layer. Rebuild
  // immediately so the selected date responds in the very same click task.
  const snapshotCards=nodes=>{
    if(reduce.matches)return null;
    const view=history.getBoundingClientRect();
    const cards=Array.from(nodes).filter(visibleInList).map(node=>({node,rect:node.getBoundingClientRect()}));
    const layer=document.createElement('div');
    layer.setAttribute('aria-hidden','true');
    layer.inert=true;
    layer.className='history-outgoing-layer';
    Object.assign(layer.style,{position:'fixed',left:'0',top:'0',width:`${view.width}px`,height:`${view.height}px`,overflow:'hidden',pointerEvents:'none',zIndex:'2'});
    for(const {node,rect} of cards){
      const clone=node.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('[id]').forEach(child=>child.removeAttribute('id'));
      clone.classList.remove('history-row-pending');
      Object.assign(clone.style,{position:'absolute',margin:'0',left:`${rect.left-view.left}px`,top:`${rect.top-view.top}px`,width:`${rect.width}px`,height:`${rect.height}px`,boxSizing:'border-box',animation:'none'});
      layer.append(clone);
    }
    return layer;
  };
  const fold=(nodes)=>{
    const visible=Array.from(nodes).filter(visibleInList);
    return awaitMotion(visible.map((node,i)=>motion(node,
      [{clipPath:getComputedStyle(node).clipPath==='none'?'inset(0 0 0% 0)':getComputedStyle(node).clipPath,opacity:getComputedStyle(node).opacity,translate:getComputedStyle(node).translate},
       {clipPath:'inset(0 0 100% 0)',opacity:0,translate:'0 -4px'}],
      {duration:160,fill:'forwards'})));
  };
  const returnDuration=600;
  function slideDetails(container,top,bottom,opening){
    const rows=[];
    let edge=top;
    for(const node of container.children){
      const rect=node.getBoundingClientRect();
      if(rect.top>=bottom)break;
      if(rect.bottom<=top){
        if(!opening)node.style.visibility='hidden';
        continue;
      }
      const end=Math.min(bottom,rect.bottom);
      rows.push({node,rect,span:end-edge,base:edge});
      edge=end;
    }
    const count=rows.length;
    if(!count)return [];
    const spread=Math.min(120,(count-1)*30);
    const step=spread/Math.max(1,count-1);
    const windowMs=opening?250:380;
    const duration=windowMs-spread;
    // Sample a common timeline once. Each row grows out of the preceding
    // row's moving lower edge, so adjacent labels cannot cross or overlap.
    const frames=rows.map(()=>[]);
    const samples=Math.ceil(windowMs/10);
    for(let tick=0;tick<=samples;tick++){
      const time=windowMs*tick/samples;
      let cursor=top;
      rows.forEach(({rect,span,base},i)=>{
        const delay=(opening?i:count-1-i)*step;
        const t=Math.max(0,Math.min(1,(time-delay)/duration));
        const eased=t*t*(3-2*t);
        const visible=span*(opening?eased:1-eased);
        const dy=cursor-base+visible-span;
        const crop=Math.max(0,base-rect.top+span-visible);
        frames[i].push({transform:`translateY(${dy}px)`,
          clipPath:`inset(${crop}px 0 ${Math.max(0,rect.bottom-bottom)}px 0)`});
        cursor+=visible;
      });
    }
    return rows.map(({node},i)=>motion(node,frames[i],{
      duration:windowMs,delay:opening?270:0,easing:'linear',fill:'both'
    }));
  }
  window.WaterHistoryMotion={
    async transition(dateKey,opening,render){
      if(historyBusy)return;
      const token=historyEpoch;
      historyBusy=true;observer.disconnect();
      history.classList.add('history-motion-managed');
      const source=Array.from(history.querySelectorAll('.history-item-month')).find(row=>row.dataset.dateKey===dateKey);
      if(opening&&!history.querySelector('.is-expanded'))overviewScroll=history.scrollTop;
      let outgoingLayer=null;
      const animations=[];
      let target;
      try {
        if(token!==historyEpoch||!armed)return;
        const sourceRect=source?.getBoundingClientRect();
        const view=history.getBoundingClientRect();
        const oldDetails=history.querySelector('.history-day-details')?.getBoundingClientRect();
        const normalBorder=opening&&source?getComputedStyle(source).borderColor:'rgb(221, 221, 221)';
        outgoingLayer=snapshotCards(opening
          ?Array.from(history.querySelectorAll('.history-item-month')).filter(row=>row!==source)
          :history.querySelectorAll('.history-day-detail-row'));
        render();
        history.scrollTop=opening?0:overviewScroll;
        paintHistoryHeading();
        if(outgoingLayer){
          history.append(outgoingLayer);
          // The transformed month pager can be the fixed positioning ancestor.
          // Align the snapshot in viewport coordinates before measuring travel.
          const placed=outgoingLayer.getBoundingClientRect();
          outgoingLayer.style.left=`${view.left-placed.left}px`;
          outgoingLayer.style.top=`${view.top-placed.top}px`;
        }
        const dates=Array.from(history.querySelectorAll(':scope > .history-item-month'));
        target=dates.find(row=>row.dataset.dateKey===dateKey);
        if(!target||!sourceRect||reduce.matches||document.hidden)return;
        const targetRect=target.getBoundingClientRect();
        const overview=opening?sourceRect:targetRect;
        const expanded=opening?targetRect:sourceRect;
        const delta=overview.top-expanded.top;
        const travel={duration:300,delay:opening?0:returnDuration-300,
          direction:opening?'normal':'reverse',fill:'both'};
        const selectedBorder='rgb(85, 85, 85)';
        const rest=opening?'translateY(0)':`translateY(${-delta}px)`;
        const start=opening?`translateY(${delta}px)`:'translateY(0)';
        animations.push(motion(target,[
          {transform:start,borderColor:normalBorder,easing:'ease-out'},
          {transform:start,borderColor:selectedBorder,offset:.12,easing:morphEase},
          {transform:rest,borderColor:selectedBorder}
        ],{...travel,duration:opening?300:returnDuration-260,delay:opening?0:260,easing:'linear'}));

        // Move each half as a block so adjacent dates never pass one another.
        const rows=opening?Array.from(outgoingLayer.children):dates.filter(row=>row!==target&&visibleInList(row));
        const bounds=opening?view:history.getBoundingClientRect();
        const positions=rows.map(row=>row.getBoundingClientRect().top);
        rows.forEach((row,i)=>{
          if(!opening)seen.add(row.dataset.dateKey);
          const dy=positions[i]<overview.top?bounds.top-overview.top-12:bounds.bottom-overview.bottom+12;
          animations.push(motion(row,[{transform:'translateY(0)'},{transform:`translateY(${dy}px)`}],
            {...travel,easing:morphEase}));
        });
        if(opening){
          const details=history.querySelector('.history-day-details');
          const rect=details.getBoundingClientRect();
          animations.push(...slideDetails(details,rect.top,bounds.bottom,true));
        }else if(oldDetails){
          // The returning date is a grid item, above the snapshot until it clears.
          target.style.zIndex='3';
          const top=Math.max(expanded.bottom,view.top);
          animations.push(...slideDetails(outgoingLayer,top,view.bottom,false));
        }
        await awaitMotion(animations);
      }finally{
        for(const animation of animations)animation?.cancel();
        target?.style.removeProperty('z-index');
        outgoingLayer?.remove();
        if(token===historyEpoch){
          historyBusy=false;history.classList.remove('history-motion-managed');observeRows();
        }
      }
    },
    close(){
      if(closePromise)return closePromise;
      ++historyEpoch;historyBusy=true;observer.disconnect();
      history.classList.add('history-motion-managed');
      closePromise=fold(history.querySelectorAll('.history-item-month:not(.is-collapsed-sibling),.history-day-detail-row'))
        .finally(()=>{armed=false;history.style.visibility='hidden';historyBusy=false;closePromise=null;history.classList.remove('history-motion-managed');});
      return closePromise;
    }
  };
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.channel !== 'water-editor') return;
    if (event.data.action === 'browse-open') { ++historyEpoch;historyBusy=false;history.classList.remove('history-motion-managed');armed = false; seen.clear(); observer.disconnect(); stop(); history.style.visibility='hidden'; }
    if (event.data.action === 'browse-revealing' || event.data.action === 'browse-entered') {
      if(armed)return;
      armed = true; paintHistoryHeading(); observeRows(); history.style.visibility='';
    }
  });

  // The amount visibly travels from quick entry to the classification step.
  let amountOrigin = null;
  document.addEventListener('click', event => {
    if (event.target.closest('#quickExpenseContinueBtn') && document.body.classList.contains('quick-expense-mode')) {
      amountOrigin = document.querySelector('#remainingBudget').getBoundingClientRect();
    }
  }, true);
  let previousMode = document.body.dataset.mode;
  new MutationObserver(() => {
    const mode = document.body.dataset.mode;
    if (mode === previousMode) return;
    previousMode = mode;
    if (mode !== 'record') return;
    // Mutation observers run before paint: install the first frame now, not
    // after the new layout has already appeared for one frame.
    {
      const amount = document.querySelector('.record-amount-field');
      const to = amount.getBoundingClientRect();
      if (amountOrigin && to.width && to.height) {
        const from = amountOrigin;
        motion(amount, [
          { translate: `${from.x + from.width / 2 - to.x - to.width / 2}px ${from.y + from.height / 2 - to.y - to.height / 2}px`, scale: '1.12', opacity: 1 },
          { translate: '0 0', scale: '1', opacity: 1 }
        ], { duration: 480 });
      }
      amountOrigin = null;
      for(const field of document.querySelectorAll('.record-time-field,.record-category-field')) {
        motion(field,[{opacity:0,translate:'0 6px'},{opacity:1,translate:'0 0'}],{duration:180,delay:240});
      }
      unfoldCategories();
      motion(document.querySelector('.record-action-dock'), [{ opacity: 0, translate: '0 12px' }, { opacity: 1, translate: '0 0' }], { delay: 110 });
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['data-mode'] });
}

const settings = document.querySelector('#settingsPage');
if (settings) {
  scrollTitle(settings,settings.querySelector('h2'),document.querySelector('#settingsBack'));
  const detailHeaders = new Map();
  document.querySelectorAll('.water-settings-detail').forEach(page => {
    const title = page.querySelector('h2');
    const back = page.querySelector('.settings-detail-back');
    detailHeaders.set(page, {title, back, paint: scrollTitle(page, title, back)});
  });
  let detailFlight;

  function stopDetailFlight() {
    if (!detailFlight) return;
    detailFlight.animations.forEach(animation => animation.cancel());
    detailFlight.source.classList.remove('settings-detail-source');
    settings.parentElement.classList.remove('settings-detail-transferring');
    detailFlight = null;
  }

  function detailTitlePosition(node) {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      left: rect.left,
      top: rect.top,
      size: parseFloat(style.fontSize) * rect.height / parseFloat(style.lineHeight)
    };
  }

  function settingsDetailTransition(page, source, open, animate = true) {
    const header = detailHeaders.get(page);
    if (!source || !header || !animate || reduce.matches || document.hidden) {
      stopDetailFlight();
      return;
    }
    if (detailFlight) {
      if (detailFlight.open !== open) {
        detailFlight.open = open;
        detailFlight.animations.forEach(animation => animation.reverse());
      }
    } else {
      const {title, back, paint} = header;
      paint();
      const from = detailTitlePosition(source);
      const to = detailTitlePosition(title);
      if (!from.size || !to.size) return;
      const stage = settings.parentElement;
      // Animate the real heading so its final frame matches the resting text.
      const headingScale = Number(getComputedStyle(title).scale) || 1;
      const titleFrames = [
        {translate: `${from.left - to.left}px ${from.top - to.top}px`, scale: String(headingScale * from.size / to.size)},
        {translate: '0 0', scale: String(headingScale)}
      ];

      const content = page.querySelector('.settings-detail-body');
      const footer = page.querySelector('.sms-rule-footer');
      const headerBottom = title.closest('.water-scroll-heading').getBoundingClientRect().bottom;
      const visibleTop = Math.max(content.getBoundingClientRect().top, headerBottom);
      const distance = Math.max(0, stage.getBoundingClientRect().bottom - visibleTop) + 8;
      const contentFrames = [
        {transform: `translate3d(0,${distance}px,0)`},
        {transform: 'translate3d(0,0,0)'}
      ];
      const duration = 520;
      const transitions = [
        [title, titleFrames],
        [source.closest('#loginPage') || settings, [{opacity: 1}, {opacity: 0, offset: .58}, {opacity: 0}]],
        [back, [{opacity: 0}, {opacity: 0, offset: .3}, {opacity: Number(getComputedStyle(back).opacity)}]],
        [content, contentFrames]
      ];
      if (footer) transitions.push([footer, contentFrames]);
      stage.classList.add('settings-detail-transferring');
      source.classList.add('settings-detail-source');
      const animations = transitions.map(([node, frames]) => {
        const animation = node.animate(frames, {duration, easing: morphEase, fill: 'both'});
        if (!open) {
          animation.currentTime = duration;
          animation.reverse();
        }
        return animation;
      });
      detailFlight = {animations, open, source};
    }

    const current = detailFlight;
    return Promise.allSettled(current.animations.map(animation => animation.finished)).then(() => {
      if (detailFlight === current && current.open === open) stopDetailFlight();
    });
  }

  if (detailHeaders.size) {
    reduce.addEventListener('change', stopDetailFlight);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopDetailFlight(); });
    addEventListener('resize', stopDetailFlight);
  }
  let entryProgress=0;
  const paintSettings=()=>{
    const p=reduce.matches?1:entryProgress;
    settings.querySelectorAll('.settings-section').forEach(section=>{
      const scale=reduce.matches?1:1-.04*(1-p);
      section.style.transformOrigin='left top';
      section.style.scale=String(scale);
      section.style.translate=`0 ${reduce.matches?0:22*(1-p)}px`;
    });
    maskHeadingContent(settings,settings.querySelector('.water-scroll-heading'));
  };
  window.WaterMotion = {
    settingsProgress(p) {
      if (p === entryProgress) return;
      entryProgress = p;
      paintSettings();
    },
    settingsDetailTransition,
    get settingsDetailInFlight() { return !!detailFlight; }
  };
  reduce.addEventListener('change',paintSettings);
  addEventListener('resize',paintSettings);
  for (const page of [document.querySelector('#loginPage')]) {
    scrollTitle(page,page.querySelector('h2'),document.querySelector('#loginBack'));
  }
}

// Each leaf rotates about the shared hub, from a folded stack to its own
// angle. Real controls stay in place; visual copies never receive input.
let clearCategoryFan=()=>{};
function unfoldCategories(){
  const wheel=document.querySelector('#purposeOptions');
  if(!wheel||document.body.dataset.mode!=='record')return;
  clearCategoryFan();
  if(reduce.matches||document.hidden)return;
  const buttons=Array.from(wheel.querySelectorAll('.category-segment'));
  const dividers=Array.from(wheel.querySelectorAll('.category-divider'));
  const layer=document.createElement('div');
  layer.className='category-fan-leaves';
  layer.setAttribute('aria-hidden','true');layer.inert=true;
  Object.assign(layer.style,{position:'absolute',inset:'0',pointerEvents:'none',zIndex:'4'});
  const animations=[];
  const turnDuration=Math.max(24,Math.min(85,280/Math.max(1,buttons.length)));
  const settleDuration=12;
  const totalDuration=buttons.length*turnDuration+Math.max(0,buttons.length-1)*settleDuration;
  buttons.forEach((button,i)=>{
    const leaf=document.createElement('div');
    Object.assign(leaf.style,{position:'absolute',inset:'0',transformOrigin:'50% 50%'});
    const center=Math.atan2(parseFloat(button.style.top)-50,parseFloat(button.style.left)-50);
    const half=Math.PI/buttons.length;
    const point=angle=>`${50+49.7*Math.cos(angle)} ${50+49.7*Math.sin(angle)}`;
    const arc=document.createElementNS('http://www.w3.org/2000/svg','svg');
    arc.setAttribute('viewBox','0 0 100 100');
    Object.assign(arc.style,{position:'absolute',inset:'0',width:'100%',height:'100%',overflow:'visible'});
    const path=document.createElementNS(arc.namespaceURI,'path');
    path.setAttribute('d',buttons.length===1?'M 50 .3 A 49.7 49.7 0 1 1 49.99 .3':`M ${point(center-half)} A 49.7 49.7 0 ${half>Math.PI/2?1:0} 1 ${point(center+half)}`);
    path.setAttribute('fill','none');path.setAttribute('stroke','var(--category-divider)');path.setAttribute('stroke-width','.3');path.setAttribute('opacity','.68');
    arc.append(path);leaf.append(arc);
    for(const node of [dividers[i],button].filter(Boolean)){
      const copy=node.cloneNode(true);copy.removeAttribute('id');
      copy.querySelectorAll('[id]').forEach(child=>child.removeAttribute('id'));
      copy.style.animation='none';leaf.append(copy);
    }
    if(i===0&&buttons.length>1){
      const leadingEdge=dividers.at(-1).cloneNode(true);
      leadingEdge.classList.add('category-fan-leading-edge');
      leadingEdge.style.animation='none';leaf.append(leadingEdge);
    }
    layer.append(leaf);
    animations.push(motion(leaf,[
      {transform:`rotate(${i===0?-24:-360/buttons.length}deg)`,opacity:0,easing:'cubic-bezier(.16,1,.3,1)'},
      {transform:'rotate(0deg)',opacity:1,offset:.85},
      {transform:'rotate(0deg)',opacity:1}
    ],{duration:turnDuration,delay:i*(turnDuration+settleDuration),easing:'linear'}));
  });
  wheel.append(layer);
  wheel.classList.add('category-fan-active');
  for(const node of wheel.querySelectorAll(':scope > .category-options,:scope > .category-dividers')){
    animations.push(motion(node,[{opacity:0},{opacity:0}],{duration:totalDuration,fill:'both'}));
  }
  const cleanup=()=>{animations.forEach(a=>a?.cancel());layer.remove();if(clearCategoryFan===cleanup)wheel.classList.remove('category-fan-active');};
  clearCategoryFan=cleanup;
  Promise.all(animations.filter(Boolean).map(a=>a.finished.catch(()=>{}))).then(cleanup);
}
document.addEventListener('water-category-enter',unfoldCategories);
