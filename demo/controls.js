import { sizes, views } from './tour.js';

export function connectControls(tour, requestDraw, tap) {
  const byId=id=>document.getElementById(id);
  const canvas=byId('flight'), menu=byId('views'), choose=byId('choose');
  const previous=byId('previous'), next=byId('next');
  const choices=[...document.querySelectorAll('.choices button')];
  const links=[...menu.querySelectorAll('button')];
  const progress=next.querySelector('.progress');
  const copy=byId('copy'), name=byId('name'), line=byId('line');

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
      tour.setCount(sizes[i]);
      update();
      requestDraw();
    };
  });

  document.addEventListener('pointerdown',takeOver,{once:true,capture:true});
  document.addEventListener('keydown',event=>{
    if(event.altKey || event.metaKey || event.ctrlKey) return;
    if(event.key==='Tab') takeOver();
    if(event.key==='Escape' && !menu.hidden) {
      showMenu(false);
      choose.focus({preventScroll:true});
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
    start={id:e.pointerId,x:e.clientX,y:e.clientY};
  };
  canvas.onpointercancel=canvas.onlostpointercapture=()=>{start=null;};
  canvas.onpointerup=e=>{
    if(!start || e.pointerId!==start.id) return;
    const dx=e.clientX-start.x,dy=e.clientY-start.y;
    start=null;
    const rect=canvas.getBoundingClientRect();
    if(Math.abs(dx)>Math.min(48,.1*rect.width) && Math.abs(dx)>1.3*Math.abs(dy)) {
      select(tour.index+(dx<0 ? 1 : -1));
    } else if(Math.hypot(dx,dy)<9) {
      if(!menu.hidden) return showMenu(false);
      tap((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height,e.shiftKey);
    }
  };

  update();
  if(!tour.automatic) takeOver();
  for(const button of [previous,next,choose,...choices]) button.disabled=false;
  return {
    update,select,takeOver,
    advance(){ if(tour.automatic) progress.style.strokeDashoffset=1-tour.progress; },
  };
}
