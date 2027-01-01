// node tools/preview.mjs [output-directory]. Orthographic, two samples per
// axis. Compare sheet shading and silhouette, not the lens or meadow shadows.
import { writeFile, mkdir } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import * as T from 'three';
import { poseVertex } from 'crowdedjs';
import { gap } from '../demo/membrane.js';
import { monarch } from '../demo/wing.js';
import { width, height, layerOffset, resolution, scales, scaleWeight } from '../demo/scales.js';
import { landingHeading, monarchSize, legReach, legTip, tongueTip } from '../demo/flight.js';
import { landingFlower } from './bake/meadow.mjs';

const dir=process.argv[2]??'out/macro';
await mkdir(dir,{recursive:true});
const W=1600,H=1420,S=2,w=W*S,h=H*S,zoom=939*S;
const {min,max,abs,sqrt,round,floor}=Math;
const v=(...args)=>new T.Vector3(...args);
const lights=[[.34,.48,.85],[-.93,.35,.04],[.118,.145,-.982]].map(a=>v(...a).normalize());
const names=['front','grazing','back'];
const buffers=lights.map(()=>new Uint8Array(w*h*3));
const zbuf=new Float32Array(w*h).fill(-10);
const {pigment,relief}=scales();
const model=monarch(new T.Texture()).feeding;
const pose={clip:'settle',time:.7};
const tips=[legTip(-1,-1),legTip(-1,1),legTip(1,-1),legTip(1,1),tongueTip];
const turn=new T.Matrix4().makeRotationY(landingHeading);
const eye=new T.Matrix4().makeRotationX(.125);
const axis=v(),normal=v(),U=v(),V=v(),shade=v(),albedo=v();
const srgb=Array.from({length:256},(_,i)=>new T.Color(i/255,0,0).convertSRGBToLinear().r);
const encode=x=>round(255*min(1,max(0,x)**(1/2.2)));
function address(x,y,back) {
  return 4*(min(height-1,max(0,floor((y+back*layerOffset)*resolution)))*width+min(width-1,max(0,floor(x*resolution))));
}

// CPU counterpart of membrane.js. Supersample the actual pigment and relief
// texels. The projected shadow here is a single tap instead of a biased mip.
function wing(x,y,back,filter,k,tube) {
  const j=address(x,y,back);
  if(pigment[j+3]<117) return false;
  const shingle=(relief[j+3]/255-.5)*filter,orange=relief[j+2]/255;
  const facing=axis.z<0?-1:1;
  normal.copy(axis).multiplyScalar(facing)
    .addScaledVector(U,-(relief[j]-128)*2.02/255*(1-tube)-shingle)
    .addScaledVector(V,-(relief[j+1]-128)*2.02/255*(1-tube)-.54*shingle).normalize();
  const rim=(1-abs(normal.z))**3;
  for(let i=0;i<3;i++) {
    const L=lights[i],toward=axis.dot(L)*(1-2*back),inc=normal.dot(L);
    const t=gap*min(1,x/55)/max(.135,toward),q=y+V.dot(L)*t;
    const hit=address(x+U.dot(L)*t,q,1-back);
    const lit=toward>0 && (back?q<235:q>144)?1-.77*pigment[hit+3]/255:1;
    const glint=abs((inc+normal.z)/sqrt(2+2*L.z))**18;
    const velvet=(.046*rim+.052*glint+.024*shingle)*lit*(1-.62*orange);
    for(let c=0;c<3;c++) {
      const dye=srgb[pigment[j+c]];
      const direct=[1.38,1.14,.92][c]*max(0,inc)*lit;
      const through=.72**2*dye/(1-(.31*dye)**2)*orange*max(0,-inc)*lit*[2.06,1.57,1.24][c];
      buffers[i][3*k+c]=encode(dye*((c?.54:.58)+.12*facing*axis.y+direct)+through+[1,.84,.72][c]*velvet);
    }
  }
  return true;
}
function mesh(part) {
  const {geometry}=part,plant=!part.mesh;
  const {position,normal:n,color,uv,hind,rib,transmission}=geometry.attributes;
  const side=part.mesh?.name==='port'?-1:1;
  const orient=plant?eye.clone():eye.clone().multiply(turn);
  if(hind) orient.multiply(new T.Matrix4().makeRotationZ(1.19*side)).scale(v(side,1,1));
  const vertices=[];
  for(let i=0;i<position.count;i++) {
    const point=plant?v().fromBufferAttribute(position,i).divideScalar(monarchSize).add(v(0,-legReach,0)):
      poseVertex(model,part,i,pose).applyMatrix4(turn);
    const N=v().fromBufferAttribute(n,i).transformDirection(orient);
    const rgb=color?v().fromBufferAttribute(color,i):v();
    if(plant) {
      const q=point.clone().applyAxisAngle(v(0,1,0),-landingHeading);
      let occlusion=.41*Math.exp(-((q.x/.106)**2+(q.z/.25)**2));
      for(const [x,,z] of tips) occlusion+=.68*Math.exp(-(((q.x-x)**2+(q.z-z)**2)/.0006));
      const rim=transmission.getX(i)*(.57+.43*uv.getY(i));
      rgb.multiply(v(.69+rim*2.7,.92+rim*1.3,1.03+rim)).multiplyScalar(1-min(.88,occlusion)*Math.exp(-(((q.y+legReach)/.058)**2)));
    }
    point.applyMatrix4(eye);
    vertices.push({point,N,rgb,x:w*.475+point.x*zoom,y:h*.655-point.y*zoom,
      u:uv.getX(i)*256,t:(1-uv.getY(i))*384,back:hind?.getX(i),tube:rib?.getX(i)});
  }
  const index=geometry.index.array;
  for(let j=0;j<index.length;j+=3) {
    const a=vertices[index[j]],b=vertices[index[j+1]],c=vertices[index[j+2]];
    const x0=max(0,Math.ceil(min(a.x,b.x,c.x))),x1=min(w-1,max(a.x,b.x,c.x));
    const y0=max(0,Math.ceil(min(a.y,b.y,c.y))),y1=min(h-1,max(a.y,b.y,c.y));
    const dx=b.x-a.x,dy=b.y-a.y,ex=c.x-a.x,ey=c.y-a.y,det=dx*ey-dy*ex;
    if(!det) continue;
    let filter;
    if(hind) {
      const du=b.u-a.u,dv=b.t-a.t,eu=c.u-a.u,ev=c.t-a.t;
      const B=b.point.clone().sub(a.point),C=c.point.clone().sub(a.point);
      U.copy(B).multiplyScalar(ev).addScaledVector(C,-dv).normalize();
      V.copy(C).multiplyScalar(du).addScaledVector(B,-eu).normalize();
      filter=scaleWeight(S*max(Math.hypot(ey*du-dy*eu,ey*dv-dy*ev),Math.hypot(dx*eu-ex*du,dx*ev-ex*dv))/abs(det));
    }
    for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) {
      const m=((x-a.x)*ey-(y-a.y)*ex)/det,r=((y-a.y)*dx-(x-a.x)*dy)/det,l=1-m-r;
      if(min(l,m,r)<-1e-8) continue;
      const z=a.point.z*l+b.point.z*m+c.point.z*r,k=y*w+x;
      if(z<=zbuf[k]) continue;
      axis.copy(a.N).multiplyScalar(l).addScaledVector(b.N,m).addScaledVector(c.N,r).normalize();
      if(hind) {
        if(!wing(a.u*l+b.u*m+c.u*r,a.t*l+b.t*m+c.t*r,a.back,filter,k,a.tube)) continue;
      } else {
        if(axis.z<0) axis.negate();
        albedo.copy(a.rgb).multiplyScalar(l).addScaledVector(b.rgb,m).addScaledVector(c.rgb,r);
        for(let i=0;i<3;i++) {
          const d=max(0,axis.dot(lights[i]));
          shade.set(.44+1.4*d,.38+.91*d,.32+.48*d).multiply(albedo);
          for(let channel=0;channel<3;channel++) buffers[i][k*3+channel]=encode(shade.getComponent(channel));
        }
      }
      zbuf[k]=z;
    }
  }
}
for(const part of model.levels[0].parts) mesh(part);
mesh({geometry:landingFlower(3,3)});
function chunk(name,data) {
  const bytes=Buffer.alloc(12+data.length);
  bytes.writeUInt32BE(data.length);bytes.write(name,4);bytes.set(data,8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);
  return bytes;
}
for(const [i,buffer] of buffers.entries()) {
  const raw=Buffer.alloc((W*3+1)*H);
  for(let y=0;y<H;y++) for(let x=0;x<W;x++) for(let c=0;c<3;c++) {
    const k=(y*w+x)*S;
    let sum=0;
    for(const j of [k,k+1,k+w,k+w+1]) {
      const bg=[128,130,85][c]+56-85*y/H+11*Math.cos(.016*x+.013*y);
      sum+=zbuf[j]===-10?bg:buffer[3*j+c];
    }
    raw[y*(W*3+1)+1+x*3+c]=round(sum*.25);
  }
  const head=Buffer.alloc(13);
  head.writeUInt32BE(W);head.writeUInt32BE(H,4);head.set([8,2],8);
  await writeFile(`${dir}/${names[i]}.png`,Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
}
