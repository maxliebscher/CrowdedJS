import { createRandom, hash } from 'crowdedjs';

const { sin, cos, sqrt, min, max, PI } = Math;
const clamp = (x, a, b) => min(b, max(a, x));
const ease = x => (1 - cos(PI * clamp(x, 0, 1))) / 2;
export const monarchSize = .138;
// All four feet and the proboscis meet florets on the same ring.
export const legReach = .165;
export const landingHeading = 1.08;
const footRadius=.126;
export function legTip(side,i,landing=true) {
  const angle=landing ? i*.84+side*.065 : i*.71+side*.17;
  return [side*footRadius*cos(angle),-legReach,footRadius*sin(angle)];
}
export const tongueTip = [0,-legReach,footRadius];
export const nearCount = 96;
export const maxCount = 12000;
export const flowers = [
  [-.44, 1.07, 3.75], [.84, 1.18, 3.4], [-1.52, 1.03, 2.85],
  [.21, .91, 3.58], [1.32, .91, 3.04], [-.72, .87, 2.56],
];

// The foreground uses conservative spheres that include fully extended wings.
export function separate(flies, n) {
  for(let i=0;i<n;i++) flies[i].tempoShift=0;
  for (let pass = 0; pass < 24; pass++) {
    let overlaps = 0;
    for (let i = 1; i < n; i++) {
      const a = flies[i];
      for (let j = 0; j < i; j++) {
        const b = flies[j], r = (a.size + b.size) * 1.33;
        let x = a.x-b.x, y = a.y-b.y, z = a.z-b.z;
        let d2 = x*x+y*y+z*z;
        if (!pass && d2<.56 && !a.rest && !b.rest) {
          // Two similar wing clocks can stay in step for several beats.
          // Ease their tempos apart without jumping either wing's phase.
          const beats=(a.clock-b.clock)/.45;
          const match=1-Math.abs(beats-Math.round(beats))/.18;
          if (match>0) {
            const shift=(a.beat>b.beat ? .16 : -.16)*match*(1-d2/.56);
            a.tempoShift+=shift;
            b.tempoShift-=shift;
          }
        }
        if (d2 >= r*r) continue;
        if (d2 < 1e-14) { x = 1e-7; d2 = x*x; }
        const push = r / sqrt(d2) - 1;
        // Give the approaching butterfly the landing lane. In a crowd,
        // the airborne neighbour yields instead of moving a loaded stem.
        const share = a.rest > b.rest ? 0 : b.rest > a.rest ? 1 : .5;
        a.x += x*push*share;
        a.y = max(a.floor, a.y+y*push*share);
        a.z += z*push*share;
        b.x -= x*push*(1-share);
        b.y = max(b.floor, b.y-y*push*(1-share));
        b.z -= z*push*(1-share);
        if (push > .00001) overlaps++;
      }
    }
    if (!overlaps) break;
  }
}

export function swarm(limit,staging) {
  const rand = createRandom(714);
  const flies = Array.from({length:limit}, (_,i) => {
    const far = i >= nearCount;
    const phase = [.98,1.45,4.7,2.52][i] ?? rand()*6.28;
    // Interleave depth strata so short prefixes span the whole valley.
    const depth = far ? ((i*37)%97+rand())/97 : 0;
    return {
      far, phase, speed:rand.range(.8,1.25), offset:rand.signed(),
      size:monarchSize,
      depth, extent:sqrt(max(0,i-320)/(maxCount-320)), home:rand.signed(), lane:rand.signed(), group:i%4,
      x:0, y:0, z:0, floor:0, bank:0, heading:0, rest:0, turn:0,
      stream:ease((i-320)/850),
      initial:i===0 ? .075 : rand()*.45, beat:.82+.43*hash(974,i), clock:0, tempoShift:0,
      dip:0, fold:0, arrival:-100, strength:0, flash:0, via:-1,
      pushX:0, pushY:0, carryX:0, carryY:0, carry:0,
    };
  });
  let time = 0, count = 0, event = null, width=1;

  // Multi-source shortest paths. A close neighbour relays the signal faster
  // than the direct wave through open air. The graph freezes at each impulse.
  function signal(x,y,scare,{sweep=false,lead=0}={}) {
    event = {x:clamp(x,-2.5,2.5), y:clamp(y,1.15,3.25), scare,sweep,at:time};
    const n = min(count,nearCount);
    const done = new Set();
    for (let i=0;i<count;i++) {
      const b = flies[i];
      b.carryX=b.pushX;
      b.carryY=b.pushY;
      b.carry=b.strength;
      const horizontal = b.x*(b.far?width:1);
      if (sweep) {
        // A front crossing the field of view, including the distant ridges.
        const u = horizontal/((6.5-b.z)*width);
        b.arrival = time+clamp(1.15+2.65*u,0,2.45)+.08*hash(332,i);
      } else {
        const d = Math.hypot(horizontal-event.x,b.y-event.y,(b.z-2)*.38)/(b.far?1+b.depth*3:1);
        b.arrival = time+d/3;
      }
      b.via = -1;
    }
    for (let k=0;k<n;k++) {
      let best = Infinity, at;
      for (let i=0;i<n;i++) if (!done.has(i) && flies[i].arrival < best) {
        best = flies[i].arrival;
        at = i;
      }
      done.add(at);
      const a = flies[at];
      for (let i=0;i<n;i++) {
        const b = flies[i];
        const d = Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
        const arrival = best+.025+d/(sweep?2.6*max(.58,width):7);
        if (d < 1.4 && arrival < b.arrival) {
          b.arrival = arrival;
          b.via = at;
        }
      }
    }
    // Sample an already travelling wave for a cut or a reduced-motion still.
    // The paths and arrival times are analytic, so no warm-up frames are needed.
    if (lead>0) {
      const total=count;
      count=0;
      time+=lead;
      step(0,total);
    }
  }

  function step(dt, total) {
    if (!dt && total===count) return;
    time += dt;
    const t = time;
    const stage=staging?.(t);
    const split = .5-.5*cos(t*1.04);
    const rise=event?.sweep ? .48 : stage?.rise??.62;
    const recovery=event ? 1-ease((t-event.at)/1.1) : 0;
    for (let i=0;i<total;i++) {
      const b = flies[i], a = b.phase+t*b.speed;
      if (!dt && i<count) continue;
      if (i>=count) b.clock=b.initial+t*b.beat;
      const group = b.group*PI/2+t*.62;
      const since = t-b.arrival;
      const pulse = since<0 || since>=3.15 ? 0 : ease(since/rise)*(1-ease((since-1.25)/1.9));
      // When a second tap changes direction, release the previous impulse
      // gradually instead of redirecting it or snapping back onto a flower.
      const remain=recovery*(1-pulse);
      const wave=pulse+remain*b.carry;
      b.strength = wave;
      b.flash = since<rise ? pulse*(1-pulse)*4 : 0;
      const perch = (!stage || stage.lead===i) && flowers[i];
      let x,y,z;
      if (perch) {
        const cycle = stage && !stage.land ? 4.5 : (t+i*1.41+4.5)%8.5;
        b.rest = ease(cycle/1.35)*(1-ease((cycle-2.65)/1.35))*(1-wave);
        const fly = 1-b.rest;
        const contact = ease((cycle-1.35)/.31)*(1-ease((cycle-2.42)/.24))*(1-wave);
        b.dip = .026*contact;
        b.fold = ease((cycle-1.25)/1.18)*(1-ease((cycle-2.49)/.73))*(1-wave);
        x = perch[0]+fly*(.26*sin(a*1.45)+.035*cos(a*.8));
        y = perch[1]+legReach*b.size-b.dip+fly*(.39+.16*cos(a*1.3)+.08*sin(5*a))+.095*sin(PI*fly);
        z = perch[2]+fly*(.37*cos(a)-.27);
      } else if (!b.far) {
        x = 1.5*b.home+1.67*split*sin(group)+.53*cos(a);
        y = 1.69+.67*b.lane+.52*split*cos(group)+.25*sin(a*1.7)+.062*cos(6*a);
        z = .17+1.8*b.offset+.74*sin(a)+.39*cos(group);
      } else {
        // Angular envelopes keep the distant flights deep without piling them
        // up on a horizontal clipping plane at the bottom of the meadow.
        const range = 9+48*b.depth+b.extent*(29+21*b.depth);
        x = range*((.41+.226*b.extent)*b.home+.155*split*sin(group)+.07*cos(a));
        z = 5-range+.72*sin(a);
        const u=x/range;
        const arc=sin(u*7+t*.72+group*.28);
        const lift=.116+.108*b.lane+.056*arc+.042*split*cos(group);
        // The large flight bends into crossing streams. Avoid a hard lower
        // edge in silhouette and leave windows of light between the groups.
        const curl=sin(5*u+.46*t+.84*b.group);
        const ribbon=.208+.081*curl+.047*sin(group-4.1*u)
          +(.044+.025*arc)*b.lane+.032*b.offset+.021*sin(a*1.8);
        y = 1.2+range*(lift+(ribbon-lift)*b.stream)+.24*cos(a*2);
      }
      b.pushX=remain*b.carryX;
      b.pushY=remain*b.carryY;
      if (pulse && event.sweep) {
        const size = b.far ? (5-z)*.165 : 1;
        b.pushX+=pulse*size*(.35+.19*cos(a*3));
        b.pushY+=pulse*size*(.85+.22*sin(a*3));
      } else if (pulse) {
        const dx = x-event.x/(b.far?width:1), dy = y-event.y;
        const distance=max(.55,Math.hypot(dx,dy));
        const reach=event.scare ? (1.13+b.extent*5)/distance
          : b.far ? -.64+.34*b.extent : -min(.55,1.2/distance);
        b.pushX+=pulse*(dx*reach+.17*cos(a*3));
        b.pushY+=pulse*(dy*reach+.17*sin(a*3)+.29);
      }
      x+=b.pushX;
      y+=b.pushY;
      // Follow the rising meadow. Ease into the canopy envelope so a low
      // arc still has vertical movement instead of skating on a plane.
      if (b.far) {
        const floor=1.27+.079*min(15,-z);
        const bend=.42-.036*z;
        y=floor+Math.log1p(Math.exp((y-floor)/bend))*bend;
      } else if (perch) {
        const crown=perch[1]+legReach*b.size-b.dip;
        b.floor=crown+(1-b.rest)*(max(1.32,crown+.2)-crown);
        y=max(y,b.floor);
      } else {
        b.floor=1.29+.082*max(0,-z)+.12*ease(z-1.3);
        y=b.floor+.135*Math.log1p(Math.exp((y-b.floor)/.135));
      }
      if(stage) ({x,y,z}=stage.guide(b,x,y,z,i));
      const smooth = i>=count || !dt ? 1 : 1-Math.exp(-dt*(perch?13:7))*(1-b.rest**4);
      const prev = b.x;
      b.x += (x-b.x)*smooth;
      b.y = max(b.floor,b.y+(y-b.y)*smooth);
      b.z += (z-b.z)*smooth;
      if (b.far) {
        // Independent, absolute phases also let a newly visible butterfly
        // join the current flight without replaying the intervening frames.
        b.heading=.67+sin(a);
        b.clock=b.initial+t*b.beat+.032*sin(a*1.4);
        b.bank=.5+.48*sin(a*2.35+b.lane);
        continue;
      }
      if (dt) b.turn+=(Math.atan((b.x-prev)/dt)-b.turn)*(1-Math.exp(-dt*8));
      b.heading = (1-b.rest)*(.87*sin(a*1.4)+b.turn*.63)+landingHeading;
      b.bank = .5+(1-b.rest)*.48*sin(a*2.35+b.turn);
      const rate=b.beat*(1+wave*.68+.055*sin(a*2.7))+clamp(b.tempoShift,-.14,.14);
      b.clock += dt*rate*(1-b.rest);
      // Ease the flight clock toward the start of the landing clip.
      const folded = .127+.016*sin(a*3);
      const delta = folded-b.clock;
      b.clock += (delta-Math.round(delta/.45)*.45)*b.rest*min(1,dt*9);
    }
    count = total;
    separate(flies,min(total,nearCount));
  }

  const figures=flightFigures(flies,()=>width);
  function reset(at,total) {
    time=at;
    count=0;
    event=null;
    for (const b of flies) {
      b.arrival=-100;
      b.via=-1;
      b.turn=b.strength=b.carry=b.carryX=b.carryY=b.pushX=b.pushY=0;
    }
    step(0,total);
  }
  return {
    flies,figures,signal,step,reset,
    ripple(lead=0){ signal(0,0,true,{sweep:true,lead}); },
    get time(){ return time; },
    resize(aspect){ width=clamp(aspect*.84,.32,1); },
  };
}

export function flightFigures(flies,width=()=>1) {
  const motion = {
    moves:true, clips:['left','right'],
    sample(t,out,f) {
      const b = flies[f.id];
      out.x=b.far ? b.x*width() : b.x; out.y=b.y; out.z=b.z;
      out.heading=b.heading;
      out.clip='left'; out.clipB='right';
      out.time=out.timeB=b.clock;
      out.mix=b.bank;
      if (b.rest>.54) {
        // Level the thorax and extend the legs before loading the stem.
        // The wings then close over the perched interval.
        out.mix*=1-ease((b.rest-.54)/.17);
        if (b.rest>.71) {
          out.clipB='settle';
          out.timeB=b.fold;
          out.mix=ease((b.rest-.71)/.29);
        }
      }
    },
  };
  return flies.map((b,i)=>({
    model:flowers[i]?'feeding':b.far?'distant':'close', scale:b.size, motion,
    tint:b.far ? 0xdaaf90 : 0xffffff,
  }));
}
