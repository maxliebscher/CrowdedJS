import { frameView } from './camera.js';
import { maxCount, nearCount, swarm } from './flight.js';

export const sizes = [nearCount, 320, 2000, maxCount];
export const views = [
  {id:'meadow', name:'Over the meadow', line:'Tap to gather them, drag to look.', duration:6},
  {id:'landing', name:'A soft landing', line:'Follow one down to a daisy.', duration:5.8},
  {id:'wave', name:'The startle wave', line:'A ripple runs left to right.', duration:4.7},
  {id:'swarm', name:'Inside the swarm', line:'Each flies its own path.', duration:5.8, wide:true},
  {id:'sun', name:'Against the sun', line:'The same swarm from afar.', duration:6.4, wide:true},
];

// All views share one set of models, instance buffers and flight state.
// Only cuts into the landing and wave need a particular moment of flight.
export function createTour(aspect, reduced=false) {
  const flock=swarm(maxCount);
  flock.resize(aspect);
  const scale=new Float32Array(maxCount);
  const start=new Float32Array(maxCount);
  let index=-1, elapsed=0, automatic=!reduced, count=0, active=0, fade=0, waveAt=0;

  function populate(total, animate) {
    count=total;
    if (animate) {
      start.set(scale);
      active=Math.max(active,count);
      fade=.3;
    } else {
      scale.fill(1,0,count);
      scale.fill(0,count);
      active=count;
      fade=0;
    }
    flock.step(0,active);
  }

  function fly(dt) {
    if (!dt) return;
    const steps=Math.max(1,Math.ceil(dt*60-.05));
    for(let i=0;i<steps;i++) flock.step(dt/steps,active);
  }

  function enter(next) {
    const previous=views[index];
    index=(next+views.length)%views.length;
    elapsed=0;
    const view=views[index];
    // A cut between these two lenses must preserve every position and beat.
    if (previous?.wide && view.wide && view!==previous) return;
    const at=view.id==='landing' ? (reduced ? 6.05 : 4.26) : view.id==='wave' ? 0 : 1.32;
    const total=view.wide ? maxCount : 320;
    flock.reset(at,total);
    populate(total,false);
    if (view.id==='wave') {
      flock.ripple(reduced ? 1.34 : .83);
      waveAt=4.8;
    }
  }

  function advance(dt) {
    if (reduced) return;
    elapsed+=dt;
    const view=views[index];
    if (automatic && elapsed>=view.duration) {
      enter(index+1);
      return;
    }
    if (view.id==='wave' && elapsed>=waveAt) {
      flock.ripple();
      waveAt=elapsed+5.6;
    }
    if (fade>0) {
      fade=Math.max(0,fade-dt);
      const fraction=1-fade/.3;
      const value=fraction*fraction*(3-2*fraction);
      for (let i=nearCount;i<active;i++) scale[i]=start[i]+(Number(i<count)-start[i])*value;
      if (!fade) active=count;
    }
    fly(dt*(view.id==='landing' ? .57 : 1));
  }
  enter(0);
  return {
    flock,scale,advance,
    get index(){ return index; },
    get count(){ return count; },
    get active(){ return active; },
    get automatic(){ return automatic; },
    get progress(){ return elapsed/views[index].duration; },
    takeOver(){ automatic=false; },
    select(next){ automatic=false; enter(next); },
    resize(aspect){ flock.resize(aspect); },
    setCount(n){ automatic=false; populate(n,!reduced); },
    setReduced(value){
      reduced=value;
      if(reduced) { automatic=false; populate(count,false); }
    },
    camera(camera){ frameView(camera,views[index].id,elapsed,flock.flies[0]); },
    signal(x,y,scare) {
      automatic=false;
      if (views[index].id==='landing') return enter(index);
      flock.signal(x,y,scare,{lead:reduced ? 1.15 : 0});
    },
  };
}
