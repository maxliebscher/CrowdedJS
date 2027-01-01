import { sizes, views } from './tour.js';

export function connectControls(tour, requestDraw, tap, look) {
  const byId=id=>document.getElementById(id);
  const canvas=byId('flight'), menu=byId('views'), choose=byId('choose');
  const previous=byId('previous'), next=byId('next');
  const choices=[...document.querySelectorAll('.choices button')];
  const links=[...menu.querySelectorAll('button')];
  const progress=next.querySelector('.progress');
  const copy=byId('copy'), name=byId('name'), line=byId('line');
  const pause=byId('pause'), footer=document.querySelector('footer');
  let paused=false;

  function update() {
    const view=views[tour.index];
    document.documentElement.dataset.view=view.id;
    name.textContent=view.name;
    line.textContent=view.line;
    choose.setAttribute('aria-label','Choose a view, '+view.name);
    links.forEach((button,i)=>button.setAttribute('aria-current',String(i===tour.index)));
    choices.forEach((button,i)=>button.setAttribute('aria-pressed',String(sizes[i]===tour.count)));
  }
  function takeOver() {
    tour.takeOver();
    copy.setAttribute('aria-live','polite');
    progress.style.visibility='hidden';
  }
  // Only the button and the space key stop the picture. Every other action carries on.
  function setPaused(value) {
    if(value===paused) return;
    paused=value;
    pause.setAttribute('aria-pressed',String(value));
    requestDraw(false);
  }
  function showMenu(open) {
    menu.hidden=!open;
    byId('options').hidden=open;
    choose.setAttribute('aria-expanded',String(open));
    if(open) links[tour.index].focus({preventScroll:true});
  }
  function select(index) {
    takeOver();
    const restore=!menu.hidden;
    showMenu(false);
    setPaused(false);
    look.reset();
    tour.select(index);
    update();
    if(restore) choose.focus({preventScroll:true});
    requestDraw();
  }
  previous.onclick=()=>select(tour.index-1);
  next.onclick=()=>select(tour.index+1);
  choose.onclick=()=>{ takeOver(); showMenu(menu.hidden); };
  links.forEach((button,i)=>{
    button.setAttribute('aria-label',button.textContent+', '+views[i].name);
    button.onclick=()=>select(i);
  });
  choices.forEach((button,i)=>{
    const label=button.textContent+', '+sizes[i].toLocaleString('en-US')+' butterflies';
    button.setAttribute('aria-label',label);
    button.onclick=()=>{
      takeOver();
      setPaused(false);
      tour.setCount(sizes[i]);
      update();
      requestDraw();
    };
  });

  pause.onclick=()=>{ takeOver(); setPaused(!paused); };
  // A clicked button keeps no focus, so that space still means pause.
  footer.addEventListener('click',event=>{ if(event.detail && event.target.closest('button')!==choose) event.target.closest('button')?.blur(); });
  let stroke;
  footer.addEventListener('pointerdown',e=>{
    stroke=e.isPrimary && e.pointerType!=='mouse' && menu.hidden ? {id:e.pointerId,x:e.clientX,y:e.clientY} : null;
  });
  footer.addEventListener('pointercancel',()=>{ stroke=null; });
  footer.addEventListener('pointerup',e=>{
    if(!stroke || e.pointerId!==stroke.id) return;
    const dx=e.clientX-stroke.x,dy=e.clientY-stroke.y;
    stroke=null;
    if(Math.abs(dx)>44 && Math.abs(dx)>1.3*Math.abs(dy)) select(tour.index+(dx<0 ? 1 : -1));
  });

  document.addEventListener('pointerdown',takeOver,{once:true,capture:true});
  document.addEventListener('keydown',event=>{
    if(event.altKey || event.metaKey || event.ctrlKey) return;
    if(event.key==='Tab') takeOver();
    if(event.key==='Escape' && !menu.hidden) {
      showMenu(false);
      choose.focus({preventScroll:true});
    }
    if(event.key===' ' && !event.target.closest?.('button:focus-visible, a:focus-visible')) {
      event.preventDefault();
      if(!event.repeat) { takeOver(); setPaused(!paused); }
    }
    if(event.key!=='ArrowLeft' && event.key!=='ArrowRight') return;
    event.preventDefault();
    select(tour.index+(event.key==='ArrowRight' ? 1 : -1));
  });

  let start;
  canvas.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0) return;
    takeOver();
    canvas.setPointerCapture(e.pointerId);
    start={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,dragged:false};
  };
  canvas.onpointercancel=canvas.onlostpointercapture=()=>{start=null;};
  canvas.onpointermove=e=>{
    if(!start || e.pointerId!==start.id) return;
    if(!start.dragged && Math.hypot(e.clientX-start.x,e.clientY-start.y)<9) return;
    start.dragged=true;
    look.drag((e.clientX-start.lastX)/canvas.clientWidth,(e.clientY-start.lastY)/canvas.clientHeight);
    start.lastX=e.clientX;start.lastY=e.clientY;
    setPaused(false);
    // The loop keeps the flight going while the lens turns.
    requestDraw(false);
  };
  canvas.onpointerup=e=>{
    if(!start || e.pointerId!==start.id) return;
    const {dragged}=start;
    start=null;
    if(dragged) return;
    if(!menu.hidden) return showMenu(false);
    setPaused(false);
    const rect=canvas.getBoundingClientRect();
    tap((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height,e.shiftKey);
  };

  update();
  if(!tour.automatic) takeOver();
  for(const button of [previous,next,choose,pause,...choices]) button.disabled=false;
  return {
    update,select,takeOver,
    get paused(){ return paused; },
    advance(){ if(tour.automatic) progress.style.strokeDashoffset=1-tour.progress; },
  };
}
