import { flightFigures, flowers, landingHeading, legReach, nearCount, separate, swarm } from './flight.js';

export const fps=60;
export const frames=21*fps;
export const count=3600;
const {sin,cos,PI}=Math;
const rad=PI/180, cycle=2*PI/21;
const ease=x=>{
  const t=Math.min(1,Math.max(0,x));
  return t*t*t*(10+t*(6*t-15));
};
const blend=(a,b,t)=>a+(b-a)*t;

// One knot per second. The first five channels are the dolly and head;
// the last five frame the flight relative to it, in lens space. At rest
// the feet, not the camera, determine the position of the thorax.
//     x     y     z    pan tilt  fov   depth  right    up  heading
const path=[
  [ .25, 1.01,3.98,  2,-5.65, 49,    .41, -.18, -.34, 1.08],
  [ .24,  .99,3.99,  1, -6, 49,    .41, -.16, -.30, 1.08],
  [ .19, 1.02,4.01,  0, -6, 48,    .43, -.10, -.25, 1.08],
  [ .04, 1.44,4.37, -6, -9, 43,    .63,  .21,  .19,  .78],
  [-.26, 2.08,4.93,-10,-20, 32,    .75, -.07, -.16,  .97],
  [-.47, 1.97,5.25, -2,-10, 28,    .87, -.32, -.05,  .97],
  [-.51, 1.46,5.18,  8,  4, 32,    .83,  .12,  .10, 1.49],
  [-.46, 1.26,4.91, 14,  9, 31,   1.31,  .39, -.18,  .73],
  [-.16, 1.37,4.51,  4, 10, 27,   2.19, -.13,  .25,  .24],
  [ .29, 1.51,4.34, -6,  6, 30,   2.98, -.48,  .00,  .95],
  [ .44, 1.88,4.62, -2,  1, 38,   3.47, -.23, -.16, 1.41],
  [ .32, 2.22,5.08,  5,  2, 43,   3.75,  .04,  .08, 1.82],
  [ .02, 2.33,5.33,  7,  2, 42,   3.59,  .34,  .02, 2.26],
  [-.34, 2.02,5.30,  7,  3, 40,   2.93,  .40, -.09, 1.68],
  [-.52, 1.48,5.04,  2,  6, 34,   1.95,  .12,  .16, 1.23],
  [-.32, 1.34,4.73, -6,  5, 30,    .87, -.29, -.14,  .59],
  [ .06, 1.69,4.76,  1, -6, 34,    .75, -.09,  .16,  .88],
  [ .38, 1.97,4.89, 10,-24, 36,    .76,  .30, -.18, 1.76],
  [ .46, 1.55,4.64,  4,-21, 40,    .64,  .02,  .02, 2.12],
  [ .37, 1.12,4.12, -3,-10, 47,    .47, -.28, -.21, 1.35],
  [ .30, 1.04,4.00,  1, -6, 49,    .41, -.20, -.32, 1.08],
];

// Closed cubic B-spline, including sub-frame shutter samples across zero.
function track(time) {
  const i=Math.floor(time), t=time-i, s=1-t;
  const knot=j=>path[(i+j+path.length)%path.length];
  const a=knot(-1), b=knot(0), c=knot(1), d=knot(2);
  return b.map((v,k)=>(a[k]*s**3 + v*(4-6*t*t+3*t**3) +
    c[k]*(4-6*s*s+3*s**3) + d[k]*t**3)/6);
}

export function filmCamera(camera,frame) {
  const [x,y,z,pan,tilt,fov]=track(frame/fps);
  camera.position.set(x,y,z);
  camera.rotation.set(tilt*rad,-pan*rad,0,'YXZ');
  camera.fov=fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

export function nameOpacity(i) {
  return ease(Math.min(i-2.5*fps,5.5*fps-i)/(.4*fps));
}

export function focusWeight(i) {
  const t=i/fps;
  return 1-ease((t-6)/1.9)*(1-ease((t-13.5)/1.65));
}

function lead(b,t,view) {
  const [x,y,z,pan,tilt,fov,d,u,v,heading]=view;
  const [px,py,pz]=flowers[3];
  const air=ease((t-1.95)/.92)*(1-ease((t-18.15)/1.14));
  b.rest=1-ease((t-1.94)/1.03)*(1-ease((t-18.30)/1.00));
  b.fold=.487+.31*sin(cycle*t*5)-.035*sin(cycle*t*10);
  b.dip=.026*(1-ease((t-1.95)/.42)*(1-ease((t-19.29)/.45)));
  b.heading=blend(landingHeading,heading+.14*sin(8*cycle*t),air);
  b.bank=.5+.42*air*sin(10*cycle*t+.7);
  const lift=.5*ease((t-2.27)/.84)*(1-ease((t-7)/2));
  b.clock=.45*(.52+43*t/21+.067*sin(cycle*t*9)+lift);
  const w=d*Math.tan(fov*rad/2), right=u*w*16/9+.024*sin(t*4.6);
  const up=v*w+.022*sin(t*6.8)+.009*cos(2*PI*b.clock/.45);
  const forward=d*cos(tilt*rad)-up*sin(tilt*rad);
  b.x=blend(px,x+forward*sin(pan*rad)+right*cos(pan*rad),air);
  b.y=blend(py+legReach*b.size-b.dip,y+d*sin(tilt*rad)+up*cos(tilt*rad),air);
  b.z=blend(pz,z-forward*cos(pan*rad)+right*sin(pan*rad),air);
}

// The crossing lanes have different heights and directions. Their long
// approaches and departures continue off the sides of the image.
const passes=[
  [4.16, 1, .38, .07], [5.58,-1,.37,-.09], [6.69, 1,.46,.10],
  [7.38,-1,.54,-.06], [8.19, 1,.45,.02], [8.98,-1,.61,.12],
  [9.63, 1,.53,-.09], [14.47,-1,.49,.10], [15.57,1,.38,-.08],
];
function cross(b,t,[when,side,depth,height]) {
  const [x,y,z,pan,tilt]=track(when);
  const a=(t-when)*cycle;
  b.x=x+depth*Math.tan(pan*rad)+side*3.1*sin(a*2);
  b.y=y+height+depth*Math.tan(tilt*rad)+.19*sin(4*a)+.046*sin(17*a)+.31*(1-cos(a));
  b.z=z-depth-3.55*(1-cos(a));
  b.heading=side*(1.13+.32*cos(a*6));
}

// A centre-out front, delayed by angular distance from the sun. The
// distant flights travel farther in world space for the same opening.
function open(b,t,x,y,z) {
  const d=5.25-z;
  const dx=x-.12*d, dy=y-2.22-.145*d;
  const r=Math.hypot(dx,dy)/d;
  const since=t-10.15-Math.min(.95,r*1.85)-.12*b.offset;
  const pulse=ease(since/.92)*(1-ease((since-1.38)/1.7));
  const amount=pulse*.205/(.045+r)*Math.exp(-r*r*4);
  b.x=x+amount*dx;
  b.y=y+amount*dy*.83;
  b.z=z;
  b.flash=sin(PI*ease(since/.92))**2;
  b.bank=blend(b.bank,.5+.43*Math.tanh(dx*10/d),pulse);
  b.clock+=.45*pulse*.32;
}

// The outer ribbon is in angular coordinates. The inner flight is in
// metres, coming up to meet the tracking shot on both sides of the wave.
export function createTake() {
  const {flies}=swarm(count);
  const figures=flightFigures(flies);
  let frame=0;
  function place(i,total) {
    const t=i/fps, a=cycle*t, view=track(t);
    const inside=ease((t-4)/3)*(1-ease((t-9)/2))+.8*ease((t-12.7)/2)*(1-ease((t-15)/2));
    const slow=a-.8*sin(a-cycle*12);
    for(let j=0;j<total;j++) {
      const b=flies[j];
      if(j===3) {
        lead(b,t,view);
        continue;
      }
      const p=b.phase+slow*(3+b.group), phase=p+b.lane;
      b.heading=.98+.91*sin(phase);
      b.bank=.5+.48*sin(2*p+b.offset);
      b.clock=b.initial+.45*(Math.round(21*b.beat/.45)*t/21+.13*sin(3*p));
      if(j>=6 && j<6+passes.length) {
        cross(b,t,passes[j-6]);
      } else if(!b.far) {
        const z=.17+2.15*b.offset+.61*sin(p)+inside*(1.36-.48*b.offset);
        const x=.16+1.84*b.home+.88*cos(p)+.55*sin(slow*2+b.group*1.57);
        const y=1.98+.49*b.lane+.32*sin(phase*2)+.064*cos(19*a+b.phase)+.38*ease((t-9)/2)*(1-ease((t-12)/2));
        b.floor=1.32+.074*Math.max(0,-z);
        open(b,t,x,y,z);
        b.y=b.floor+.14*Math.log1p(Math.exp((b.y-b.floor)/.14));
      } else {
        const d=8+52*b.depth+10*b.extent;
        const u=.074+.49*b.home+.11*cos(p)+.087*sin(slow*3+1.57*b.group);
        const arc=sin(7*u+slow*4+.33*b.group);
        const v=.162+.096*b.lane+.075*arc+.041*sin(phase*2)+.039*b.offset;
        open(b,t,d*u,1.52+d*v,5-d+.56*sin(p));
      }
    }
  }

  // Advect the avoidance displacement, not the absolute position. A cold
  // solve for every shutter sample can switch sides at a close encounter.
  // Run in once around the seam, then smooth the corrections in time.
  const near=flies.slice(0,nearCount);
  const offsets=near.map(()=>[0,0,0]);
  const lanes=[];
  for(let i=-fps*4;i<frames;i++) {
    place((i+frames)%frames,nearCount);
    near[3].rest=1; // other flights yield even when the lead is airborne
    for(let j=0;j<nearCount;j++) {
      const b=near[j], v=offsets[j];
      const {x,y,z}=b;
      b.x+=v[0]*.94; b.y+=v[1]*.94; b.z+=v[2]*.94;
      v[0]=x; v[1]=y; v[2]=z;
    }
    separate(near,nearCount);
    for(let j=0;j<nearCount;j++) {
      const b=near[j], v=offsets[j];
      v[0]=b.x-v[0]; v[1]=b.y-v[1]; v[2]=b.z-v[2];
    }
    if(i>=0) lanes.push(Float32Array.from(offsets.flat()));
  }
  function sample(i) {
    frame=(i+frames)%frames;
    place(frame,count);
    const k=Math.floor(frame), f=frame-k;
    for(let n=-5;n<=6;n++) {
      const row=lanes[(k+n+frames)%frames];
      const weight=(1+cos((n-f)*PI/6))/12;
      for(let j=0;j<nearCount;j++) {
        const b=near[j];
        b.x+=row[3*j]*weight;
        b.y+=row[3*j+1]*weight;
        b.z+=row[3*j+2]*weight;
      }
    }
    // Move just the fifth crossing along the lower edge. Apply the correction
    // after avoidance so none of the other approved tracks are displaced.
    const t=frame/fps,lane=4,dt=Math.abs(t-passes[lane][0]);
    const weight=1-ease((dt-.55)/1.35);
    if(weight>0) {
      const [,,,pan,tilt]=track(t);
      const u=pan*rad,v=tilt*rad;
      // Ease the thorax just into the frame at the middle of the pass.
      const drop=.222+.043*ease(dt/.5);
      const forward=.56*cos(v)+drop*sin(v);
      const b=flies[6+lane];
      b.x+=weight*forward*sin(u);
      b.y+=weight*(.56*sin(v)-drop*cos(v));
      b.z-=weight*forward*cos(u);
    }
  }
  sample(0);
  return {flies,figures,sample,advance(){sample(frame+1);},get time(){return frame/fps;}};
}
