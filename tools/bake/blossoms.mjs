// Fine heads for the foreground only. Keep the original stems and leaves.
// All dimensions inside a head are in millimetres.
import * as T from 'three';
import { createRandom } from 'crowdedjs';
import { legTip, tongueTip, landingHeading, monarchSize } from '../../demo/flight.js';

const { sin, cos, sqrt, PI, exp }=Math;
const golden=PI*(3-sqrt(5));
const contacts=[legTip(-1,-1),legTip(-1,1),legTip(1,-1),legTip(1,1),tongueTip].map(v=>
  new T.Vector3(...v).multiplyScalar(1000*monarchSize).applyAxisAngle(new T.Vector3(0,1,0),landingHeading));
const footRadius=Math.hypot(contacts[0].x,contacts[0].z);

function heads(plant,keep) {
  const pos=[],rgb=[],uv=[],thin=[],organ=[],faces=[];
  const base=new T.Vector3();
  let scale=.001;
  function vertex(x,y,z,color,light=1,transmission=0,t=0) {
    pos.push(base.x+x*scale,base.y+y*scale,base.z+z*scale);
    rgb.push(color[0]*light,color[1]*light,color[2]*light);
    thin.push(transmission);
    organ.push(3);
    uv.push(0,t);
    return thin.length-1;
  }
  // Successive rings from the stem to the lip. The final fan caps the centre.
  function cup(x,z,n,rings,cap,angle=0,glow=.22) {
    const start=thin.length;
    for(const [y,r,color,light,lobes=0,dx=0,dz=0] of rings) {
      const row=thin.length;
      for(let j=0;j<n;j++) {
        const a=angle+j*2*PI/n, lobe=j%2 ? lobes : 0;
        const i=vertex(x+dx+cos(a)*(r+lobe),y+.55*lobe,z+dz+sin(a)*(r+lobe),color,light,row===start?0:glow,.9);
        if(row===start) continue;
        const k=row+(j+1)%n;
        faces.push(i-n,i,k, i-n,k,k-n);
      }
    }
    const p=vertex(x+(cap[3]||0),cap[0],z+(cap[4]||0),cap[1],cap[2],glow*.63,.75);
    for(let i=0;i<n;i++) faces.push(p,p-n+(i+1)%n,p-n+i);
  }
  function finish() {
    // Smooth only the new tissue. Leaf normals in the source already include folds.
    const geom=new T.BufferGeometry();
    geom.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    geom.setIndex(faces.slice());
    geom.computeVertexNormals();
    const normals=Array.from(geom.attributes.normal.array);
    const {position:p,color,normal,transmission,organ:o,uv:tex}=plant.attributes;
    const remap=new Map();
    for(let i=0;i<plant.index.count;i+=3) {
      if(!keep(plant.index.getX(i))) continue;
      for(let k=i;k<i+3;k++) {
        const j=plant.index.getX(k);
        if(!remap.has(j)) {
          remap.set(j,thin.length);
          pos.push(p.getX(j),p.getY(j),p.getZ(j));
          normals.push(normal.getX(j),normal.getY(j),normal.getZ(j));
          rgb.push(color.getX(j),color.getY(j),color.getZ(j));
          thin.push(transmission.getX(j));
          organ.push(o.getX(j));
          uv.push(tex.getX(j),tex.getY(j));
        }
        faces.push(remap.get(j));
      }
    }
    for(const [key,data,size] of [['position',pos,3],['normal',normals,3],['color',rgb,3],
      ['organ',organ,1],['uv',uv,2],['transmission',thin,1]]) {
      geom.setAttribute(key,new T.Float32BufferAttribute(data,size));
    }
    geom.setIndex(faces);
    return geom;
  }
  return {vertex,cup,faces,finish,at(point,s){ base.copy(point);scale=.001*s; }};
}

function petals({vertex,faces},rand,detail) {
  const rows=detail ? 11 : 5, cols=detail ? 18 : 6;
  const count=detail ? 23 : 17;
  for(let i=0;i<count;i++) {
    const angle=(i+.085*rand.signed())*2*PI/count;
    const dx=cos(angle), dz=sin(angle), curl=rand.range(2,7);
    const length=rand.range(54,63), half=rand.range(8.9,11.8);
    const bend=rand.signed()*3, twist=rand.range(.7,3.8);
    const drop=rand.range(5,13)+dz*6+(i%2)*3;
    const white=[.92,.84+rand()*.1,.73+rand()*.14];
    for(let j=0;j<=rows;j++) {
      const t=j/rows, arch=sin(t*PI);
      for(let k=0;k<=cols;k++) {
        const u=2*k/cols-1;
        const notch=3.1*exp(-(((Math.abs(u)-.333)*11)**2));
        const end=half*(1-sqrt(1-u*u))+notch;
        const r=15+length*t-end*t**5;
        const s=u*half*(.29+.6*t+.29*arch)+bend*t*t;
        const veins=cos(PI*u*5);
        const fold=2.3*u*u+.6*Math.abs(u)-.22*veins;
        const y=-9+curl*arch-drop*t*t+twist*u*t+fold*(.4+.6*t);
        const p=vertex(r*dx-s*dz,y,r*dz+s*dx,white,.61+.32*t+.074*arch-.057*veins,.5+.18*t,t);
        if(j && k) faces.push(p-cols-2,p-cols-1,p, p-cols-2,p,p-1);
      }
    }
  }
}

const leaf=[.19,.24,.055], ochre=[.58,.15,.008], gold=[1,.55,.033];
const plum=[.34,.044,.12], rose=[.94,.11,.4], pink=[1,.37,.59];

// Staggered rows of pointed scales wrap the green and brown flower cup.
function bracts({vertex,faces},rand) {
  for(let i=0;i<60;i++) {
    const a=golden*i,x=cos(a),z=sin(a),t=i/60;
    const y=-47+25*t,r=4+Math.min(17,t*30);
    const edge=rand.range(11,17), tip=r+13-6*t;
    const shade=rand.range(.76,1.14);
    const p=vertex(r*x,y,r*z,leaf,.35);
    for(const s of [-1,1]) {
      vertex((tip-3)*x-5*s*z,y+.57*edge,(tip-3)*z+5*s*x,leaf,.62*shade);
    }
    vertex(tip*x,y+.61*edge,tip*z,leaf,shade,.12,.8);
    vertex((tip+1.6)*x,y+edge,(tip+1.6)*z,[.4,.15,.07],shade,.19,1);
    faces.push(p,p+1,p+3, p,p+3,p+2, p+1,p+4,p+3, p+3,p+4,p+2);
  }
}

function crown({cup},rand,purple,detail) {
  const base=purple?plum:ochre;
  const depth=purple?49:23;
  cup(0,0,24,[[-depth,3,leaf,.42],[-depth*.68,20,purple?plum:leaf,.74],
    [-12,25,base,.78],[-8,25,base,1],[-.6,15,base,1]], [6,base,.9]);
  const count=detail ? 205 : 39;
  const size=detail ? 1.65 : 3.8;
  function floret(x,z,h,a) {
    const r=size*rand.range(.81,1.1);
    const hue=purple ? rose : gold, tip=purple ? pink : gold;
    const light=rand.range(.82,1.23);
    const rings=[[purple?-13:h-5,.76*r,base,.65,0,-.17*x,-.17*z]];
    if(detail) rings.push([h-1.6,.68*r,hue,.95]);
    rings.push([h-.28,r,tip,light,.57*r]);
    cup(x,z,detail?10:5,rings,[h,hue,.78*light],a,purple?.25:.37);
  }
  // Put real florets under all four tarsi and the end of the proboscis.
  if(detail) for(const {x,z} of contacts) floret(x,z,0,rand()*6.28);
  for(let i=0;i<count;i++) {
    const a=golden*i, r=24*sqrt((i+.5)/count);
    const x=r*cos(a),z=r*sin(a);
    if(detail && contacts.some(p=>Math.hypot(x-p.x,z-p.z)<2.9)) continue;
    floret(x,z,.032*(footRadius**2-r*r)+rand.signed()*.67,a);
  }
  if(!purple) return;
  // Longer, split ray florets form the fringe of the knapweed.
  for(let i=0;i<54;i++) {
    const a=golden*i, x=cos(a), z=sin(a), h=rand.range(-6,6);
    const reach=rand.range(5,17);
    cup(21*x,21*z,10,[[-18,1.8,plum,.64],[-9,1.3,rose,.88,0,4*x,4*z],
      [h,.63,rose,.9,4,reach*x,reach*z]], [h-2,pink,.97,reach*x,reach*z],a);
  }
}

// The lead perch. Each flower has a narrow tube, five separate lobes and
// a projecting style. The five loaded collars are level with the tarsi.
function thistle({cup,vertex,faces},rand) {
  const wine=[.22,.023,.067],berry=[.64,.061,.21],blush=[1,.48,.65];
  cup(0,0,32,[[-49,3,leaf,.5],[-37,14,leaf,.44],[-24,22,leaf,.51],
    [-15,24,wine,.67],[-11,16,berry,.55]],[-8,wine,.64]);
  for(let i=0;i<115;i++) {
    const a=golden*i,t=i/115,x=cos(a),z=sin(a);
    const r=2+19*sin(1.71*t),y=-49+30*t+rand.signed()*1.7;
    const reach=rand.range(10,13)-5*t,h=rand.range(10,16),shade=rand.range(.68,1);
    // Keeled bracts with a bronze lip and a fine straw-coloured spine.
    const bend=rand.signed()*1.7;
    const rows=[[0,.46,leaf],[.22,2.8,leaf],[.43,3.6,[.14,.25,.059]],
      [.56,3.1,[.23,.28,.076]],[.67,2.08,[.34,.25,.085]],
      [.82,.32,[.54,.29,.11]],[1,.048,[.89,.64,.32]]];
    for(const [s,w,c] of rows) for(let j=-3;j<=3;j++) {
      const u=j/3,lateral=w*u+bend*s*s;
      const d=r+reach*s**.66-w*(.41*u*u+.1*Math.abs(u))+Math.max(0,s-.78)*14;
      const rib=j===0?1.26:1-.18*Math.abs(u);
      const p=vertex(d*x-lateral*z,y+s*h+.21*w*u*u,d*z+lateral*x,c,
        (.29+.71*s)*shade*rib,.14*s,s);
      if(j>-3 && s>0) faces.push(p-8,p-1,p, p-8,p,p-7);
    }
  }
  function floret(x,z,h,a,loaded=false) {
    const light=rand.range(.65,1.08);
    const s=rand.range(.53,.91),hue=rand()<.45?rose:berry;
    cup(x,z,7,[[-16,s,wine,.45,0,-.43*x,-.43*z],
      [h-4,.66*s,hue,.86*light,0,-.097*x,-.097*z],[h,s,rose,light]], [h,hue,.79],a,.25);
    for(let j=0;j<5;j++) {
      const b=a+2*PI*j/5,u=cos(b),v=sin(b);
      const l=rand.range(1.5,4.4),r=rand.range(1.1,2.4);
      const p=vertex(x+s*u-.37*v,h-.5,z+s*v+.37*u,hue,.8);
      vertex(x+s*u+.37*v,h-.5,z+s*v-.37*u,hue,.8);
      vertex(x+r*u+.026*x,h+l,z+r*v+.026*z,pink,light,.31,1);
      faces.push(p,p+1,p+2);
    }
    if(loaded) return;
    const dx=x*.09+1.4*rand.signed(),dz=z*.09+1.4*rand.signed(),top=h+rand.range(3.2,7.1);
    cup(x,z,4,[[h-.7,.21,rose,.92],[top-.83,.14,pink,light,0,dx,dz],
      [top,.26,blush,light,0,dx,dz]],[top+.32,blush,light,dx,dz],a,.3);
  }
  for(const {x,z} of contacts) floret(x,z,0,Math.atan2(z,x),true);
  for(let i=0;i<390;i++) {
    const r=32*sqrt((i+.5)/390),a=golden*i,x=r*cos(a),z=r*sin(a);
    if(contacts.some(p=>Math.hypot(x-p.x,z-p.z)<3.2)) continue;
    floret(x,z,1.9-.009*r*r+rand.signed()*1.94,a);
  }
}

export function perchHead(plant,purple,seed,[x,y,z],ground) {
  const {organ,position:p}=plant.attributes;
  const top=new T.Vector3(0,-Infinity,0);
  for(let i=0;i<p.count;i++) {
    if(organ.getX(i)===0 && p.getY(i)>top.y) top.fromBufferAttribute(p,i);
  }
  if(!Number.isFinite(top.y)) throw new Error('Missing flower stem');
  const depth=purple?.048:.022;
  let scale=y/top.y;
  for(let j=0;j<4;j++) scale=(y-depth-ground.at(x-top.x*scale,z-top.z*scale))/top.y;
  plant.translate(-top.x,-top.y,-top.z).scale(scale,scale,scale).translate(0,-depth,0);
  const mesh=heads(plant,i=>organ.getX(i)<2 ||
    (purple && (p.getY(i)<-.12 || Math.hypot(p.getX(i),p.getZ(i))>.085)));
  const rand=createRandom(680+seed);
  if(seed===3 && purple) {
    thistle(mesh,rand);
    return mesh.finish();
  }
  if(purple) bracts(mesh,rand);
  else petals(mesh,rand,true);
  crown(mesh,rand,purple,true);
  return mesh.finish();
}

// Replace the coarse umbrellas at their original branch tips. Each floret has
// a shaded throat and separated lobes, at a slightly different height.
function umbel({faces,vertex},rand) {
  const cream=[.99,.91,.8];
  for(let i=0;i<10;i++) {
    const a=golden*i,r=18*sqrt(i/10),x=r*cos(a),z=r*sin(a);
    const h=14-.012*r*r+rand.signed()*1.8;
    const root=vertex(0,-1,0,leaf,.6);
    const heart=vertex(x,h,z,gold,.78,.26,1);
    const light=rand.range(.83,1.08);
    for(let k=0;k<10;k++) {
      const t=a+2*PI*k/10, lobe=k%2, radius=lobe?6.6:3.3;
      const p=vertex(x+radius*cos(t),h+.2+2*lobe,z+radius*sin(t),cream,light,.57,.97);
      const q=heart+1+(k+1)%10;
      faces.push(root,p,q,heart,q,p);
    }
  }
}

export function nearbyHeads(plant,species,seed) {
  const {organ,joint}=plant.attributes;
  const mesh=heads(plant,i=>organ.getX(i)<2);
  const rand=createRandom(928+seed);
  const branches=new Map();
  for(let i=0;i<organ.count;i++) if(organ.getX(i)===3) {
    const tip=new T.Vector3().fromBufferAttribute(joint,i);
    const key=tip.toArray().join(',');
    const entry=branches.get(key) || {tip,n:0};
    entry.n++;
    branches.set(key,entry);
  }
  for(const {tip,n} of branches.values()) {
    if(species==='oxeyeDaisy' && n<50) continue;
    if(species==='yarrow') {
      mesh.at(tip,rand.range(.8,1.15));
      umbel(mesh,rand);
    } else {
      const s=species==='chamomile' ? .34 : .61;
      tip.y+=s*.022;
      mesh.at(tip,s);
      petals(mesh,rand,false);
      crown(mesh,rand,false,false);
    }
    if(species==='oxeyeDaisy') break;
  }
  return mesh.finish();
}
