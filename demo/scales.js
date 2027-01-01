import { fore, hind, segments } from './venation.js';

const {sin,cos,sqrt,abs,min,max,floor,round,exp,imul}=Math;
export const resolution=4, width=256*resolution, height=480*resolution;
export const layerOffset=96;
const clamp=t=>min(1,max(0,t));
function smooth(t) {
  t=clamp(t);
  return t*t*(3-2*t);
}
function hash(x,y) {
  let a=imul(x,7919)^imul(y,0x146bdb1);
  a=imul(a^(a>>>16),0x45d9f3b);
  a=imul(a^(a>>>16),0x45d9f3b);
  return a/2147483648;
}
function noise(x,y) {
  const i=floor(x),j=floor(y),u=smooth(x-i),v=smooth(y-j);
  return (hash(i,j)*(1-u)+hash(i+1,j)*u)*(1-v)+(hash(i,j+1)*(1-u)+hash(i+1,j+1)*u)*v;
}

// Scan-convert the edge and rasterise a narrow distance band around each
// curve. Keep radius separate: the chitin core is thinner than its dark cuff.
function fields(wing,offset) {
  const length=width*height/2;
  const edge=new Float32Array(length).fill(32), vein=new Float32Array(length).fill(32);
  const radius=new Float32Array(length),inside=new Uint8Array(length);
  function stroke([a,b,r],field,band) {
    const x=a[0],y=a[1],dx=b[0]-x,dy=b[1]-y;
    const inv=1/(dx*dx+dy*dy);
    const x0=max(0,floor((min(x,b[0])-band)*resolution));
    const x1=min(width,(max(x,b[0])+band)*resolution);
    const y0=max(0,floor((min(y,b[1])-band-offset)*resolution));
    const y1=min(height/2,(max(y,b[1])+band-offset)*resolution);
    for(let j=y0;j<y1;j++) {
      const v=(j+.5)/resolution+offset-y;
      if(!r && (v>=0)!==(v>=dy)) inside[j*width+round((x+v*dx/dy)*resolution)]^=1;
      for(let i=x0;i<x1;i++) {
        const u=(i+.5)/resolution-x,k=j*width+i;
        const t=clamp((u*dx+v*dy)*inv);
        const d=sqrt((u-dx*t)**2+(v-dy*t)**2)-r;
        if(d<field[k]) {
          field[k]=d;
          if(r) radius[k]=r;
        }
      }
    }
  }
  const outline=wing.outline;
  const contour=[];
  for(let i=1;i<outline.length;i++) {
    const line=['',outline[i-1].slice(-2),outline[i].slice(0,2),outline[i].slice(2)];
    for(const s of segments(wing,line)) {
      stroke(s,edge,28);
      contour.push(s);
    }
  }
  for(const line of wing.veins) for(const s of segments(wing,line)) stroke(s,vein,23);
  let fill=0;
  for(let i=0;i<length;i++) {
    fill^=inside[i];
    if(!fill) edge[i]=-edge[i];
  }
  // Flood to the actual veins rather than imposing radial wedges on the cells.
  const queue=new Int32Array(length),cell=new Float32Array(length);
  function visit(i) {
    if(edge[i]>0 && vein[i]>0 && !cell[i]) {
      cell[i]=tone;
      queue[last++]=i;
    }
  }
  let tone,last;
  for(let i=0;i<length;i++) if(!cell[i] && edge[i]>0 && vein[i]>0) {
    tone=hash(i,37)||.1;
    last=0;
    visit(i);
    for(let j=0;j<last;j++) {
      const k=queue[j];
      visit(k-1);visit(k+1);visit(k-width);visit(k+width);
    }
  }
  return {edge,vein,radius,cell,contour};
}

function ivory(contour,offset) {
  const spots=new Float32Array(width*height/2).fill(-5);
  function spot(x,y,a,b,angle,seed) {
    const c=cos(angle),s=sin(angle),r=max(a,b)*1.5+1;
    for(let j=floor((y-offset-r)*resolution);j<(y-offset+r)*resolution;j++) {
      for(let i=floor((x-r)*resolution);i<(x+r)*resolution;i++) {
        const dx=(i+.5)/resolution-x,dy=(j+.5)/resolution+offset-y;
        const u=(dx*c+dy*s)/a,v=(dy*c-dx*s)/b;
        const d=1-abs(u+.19*v*v)**2.45-abs(v+.13*u*u)**2.27;
        const k=j*width+i;
        spots[k]=max(spots[k],min(a,b)*(.54*d+.21*noise(.43*dx+seed,.42*dy)));
      }
    }
  }
  if(!offset) {
    // Subapical band across the radial and medial compartments.
    const band=[[122,80,4,2.5,-.65],[133,79,5.9,3,-.56],[153,94,9.1,5.9,-.5],
      [174,91,8,4.1,-.25],[163,118,9.5,7.3,.08],[181,122,6.1,4,.27],
      [182,146,9.6,6.3,.47],[196,155,4,3,.4],[198,178,3.9,3.1,.49],
      [169,62,5,2.7,-.48],[186,58,5.3,2.3,-.62],[193,78,7.5,4.1,.06],
      [212,89,4.7,3.2,-.25],[209,121,4,3.5,.1]];
    band.forEach((v,i)=>spot(...v,i));
  }
  let next=0,n=0;
  for(const [[x,y],[u,v]] of contour) {
    const dx=u-x,dy=v-y,len=sqrt(dx*dx+dy*dy);
    if(offset ? y<215 || x<26 : x<158 || (x<198 && y<70)) continue;
    if(next<=0) {
      const nx=-dy/len,ny=dx/len;
      const angle=Math.atan2(dy,dx);
      for(const row of [0,1]) {
        const d=(row?12.5:5.2)+hash(n,93)*.98;
        const w=(row?3.5:2.38)+.89*hash(n,row+21);
        spot(x+nx*d+ny*row*2,y+ny*d-nx*row*2,w,w*(row?.85:.66),angle+.21*hash(n,74),n);
      }
      n++;
      next+=13.3+1.9*hash(n,11);
    }
    next-=len;
  }
  return spots;
}

// Ghiradella, Hairs, Bristles, and Scales (1998): imbricated rows, free
// distal ends and longitudinal ridges. Stylised height field, not diffraction.
// Roughly one staggered row per drawing unit. Fade its relief *before* Nyquist;
// pigment, torn edges and larger mottles use the full mip chain instead.
export const scaleFade=[.23,.63];
export const scaleWeight=footprint=>1-smooth((footprint-scaleFade[0])/(scaleFade[1]-scaleFade[0]));
function tiles(x,y) {
  x*=.83;
  const j=floor(x),i=floor(y+.5*(j&1));
  const h=hash(i,j),v=y+.5*(j&1)-i-.5;
  const end=1-.74*v*v+.11*h+.04*cos(19*v);
  const lip=x-j-end;
  const grain=lip>0?hash(floor(y+.5*((j+1)&1)),j+1):h;
  return .34*grain+.26*(x-j-.5)-.68*exp(-75*lip*lip)+.09*cos(17*v);
}

// RGBA: linearised by the sampler; second map: height slopes, orange
// coverage and shingle relief. Both maps are generated once, shared by the
// feeding models. No screen-space noise, even during subpixel shutter steps.
export function scales() {
  const pigment=new Uint8Array(width*height*4),relief=new Uint8Array(pigment.length);
  const layers=[];
  for(const wing of [fore,hind]) {
    const back=wing===hind,offset=back?144:0;
    const {edge,vein,radius,cell,contour}=fields(wing,offset);
    const spots=ivory(contour,offset),profile=new Float32Array(edge.length);
    const fold=new Float32Array(edge.length);
    for(let k=0;k<edge.length;k++) {
      if(edge[k]<-4) continue;
      const i=k%width,j=floor(k/width);
      const x=(i+.5)/resolution,y=(j+.5)/resolution+offset;
      const u=x-wing.root[0],v=y-wing.root[1],r=sqrt(u*u+v*v);
      const d=vein[k],a=radius[k],core=(d+a)/max(.1,a*.72);
      const t=max(0,d),rise=t*exp(-.085*t);
      const m=noise(.08*x,.08*y),f=noise(.4*x,.4*y),fine=noise(1.34*x,1.34*y);
      const dust=hash(i,j),s=tiles(.79*x+(back?.62:-.62)*y+.51*m,.86*y+(back?-.61:.46)*x+.36*m);
      const rough=.55*f+.49*fine+.33*dust+.37*s;
      const wave=back?sin(.23*x+.071*y)+.51*sin(.24*y-.12*x):.36*sin(.2*x+.13*y);
      const e=edge[k]+wave+.22*f+.24*fine;
      const fringe=clamp(1-e)*(.62+.38*cos(7*(x+y)+f*4));
      const coverage=clamp(.5+resolution*(e+.85*fringe+.48*dust));
      // A smooth flex between ribs, plus a rounded, tapering section on
      // either face of the vein. The broad term also drives the actual mesh.
      fold[k]=.19*rise+.13*m;
      profile[k]=a*.53*sqrt(max(0,1-core*core))+.18*exp(-abs(d+a))+.25*rise+.17*m+.034*f;
      const cap=x-119-.66*(y-81)-.002*(y-118)**2+2*m;
      const border=back ? 19-12*smooth((52-x)/35) : 9+9*smooth((y-82)/93)-10*smooth((175-x)/36)*smooth((y-174)/22);
      const black=min(d,e-border,back?99:-cap,(r-18)*.42);
      const fire=smooth(.46+.6*(min(black,-spots[k]-1.9)+rough+.33*m));
      const white=smooth(.45+.74*(spots[k]+rough))*smooth(d+.42)*smooth(e-2);
      const warmth=clamp((r-20)/(back?146:190)+.106*cell[k]+.07*m+.03*f);
      const value=.9+.09*cell[k]+.064*m+.06*f+.079*fine+.063*dust+.21*s;
      const soot=(.87+.25*m+.18*f+.14*fine+.12*dust+.37*s+.25*fringe+.31*exp(-core*core));
      const occlusion=1-.35*exp(-t*.48)-.31*exp(-r*.034);
      const base=(1-white)*(1-fire)*soot;
      const orange=(1-white)*fire*value*occlusion;
      const cream=white*value;
      const index=4*(k+(back?edge.length:0));
      const byte=v=>round(max(0,min(255,v)));
      pigment[index]=byte(39*base+(214+52*warmth)*orange+256*cream);
      pigment[index+1]=byte(28*base+(62+(back?117:74)*warmth**1.6)*orange+249*cream);
      pigment[index+2]=byte(27*base+(12+(back?47:16)*warmth**3)*orange+236*cream);
      pigment[index+3]=round(255*coverage);
      relief[index+2]=byte(255*fire*(1-white));
      relief[index+3]=byte(128+149*s);
    }
    for(let k=width;k<profile.length-width;k++) {
      const i=4*(k+(back?edge.length:0));
      relief[i]=round(128+126*Math.tanh(2*(profile[k+1]-profile[k-1])));
      relief[i+1]=round(128+126*Math.tanh(2*(profile[k+width]-profile[k-width])));
    }
    layers.push(fold);
  }
  return {pigment,relief,layers};
}
