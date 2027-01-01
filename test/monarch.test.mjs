import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fore, hind, segments } from '../demo/venation.js';
import { scaleWeight, scales, width, resolution, layerOffset } from '../demo/scales.js';
import { surface } from '../demo/membrane.js';

const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
const wings=[
  [fore,['Sc','R1','R2','R3','R4','R5','M1','M2','M3','CuA1','CuA2','1A+2A']],
  [hind,['Sc+R1','Rs','M1','M2','M3','CuA1','CuA2','2A','3A']],
];
for(const [wing,names] of wings) test(`${wing===fore?'fore':'hind'}wing: closed discal cell and ordered tapered branches`,()=>{
  const {cell,veins,joints}=wing;
  assert.equal(cell[0],cell.at(-1));
  for(let i=1;i<cell.length;i++) {
    const a=cell[i-1],b=cell[i];
    assert.ok(veins.some(([,p,,q])=>(p===a && q===b)||(p===b && q===a)),`${a} to ${b}`);
  }
  const endpoints=veins.filter(line=>Array.isArray(line[3]));
  assert.deepEqual(endpoints.map(line=>line[0]),names);
  let angle=-Infinity;
  for(const [name,from,,[x,y],start,end] of endpoints) {
    assert.ok(start>end && end>0 && joints[from],name);
    const next=Math.atan2(y-joints.base[1],x-joints.base[0]);
    assert.ok(next>angle,name);
    angle=next;
  }
  const lines=veins.flatMap(line=>segments(wing,line));
  for(const [a,b] of lines) for(const [c,d] of lines) {
    assert.ok(cross(a,b,c)*cross(a,b,d)>=0 || cross(c,d,a)*cross(c,d,b)>=0,'crossing between junctions');
  }
});

test('scale relief rolls off continuously before subpixel rows alias',()=>{
  assert.equal(scaleWeight(.12),1);
  assert.ok(scaleWeight(.4)>.25 && scaleWeight(.4)<.75);
  assert.equal(scaleWeight(.65),0);
  let previous=1;
  for(let i=0;i<=2000;i++) {
    const weight=scaleWeight(i/1000);
    assert.ok(weight>=0 && weight<=previous && previous-weight<.004);
    previous=weight;
  }
});

test('ribs follow the opaque, non-transmitting cores and each triangle stays on one sheet',()=>{
  const {layers,relief,pigment}=scales();
  for(const [wing] of wings) for(const line of wing.veins) {
    const path=segments(wing,line);
    const [[x,y]]=path[Math.floor(path.length/2)];
    const row=Math.floor((y+(wing===hind?layerOffset:0))*resolution);
    const i=4*(row*width+Math.floor(x*resolution));
    assert.equal(pigment[i+3],255,line[0]);
    assert.ok(relief[i+2]<55,line[0]);
  }
  const geometry=surface(layers);
  const {uv,hind:sheet,rib}=geometry.attributes;
  const triangles=geometry.index.array;
  assert.ok(rib.array.includes(1));
  for(let i=0;i<triangles.length;i++) {
    const a=triangles[i],b=triangles[i-i%3+(i+1)%3];
    assert.equal(sheet.getX(a),sheet.getX(b));
    assert.equal(rib.getX(a),rib.getX(b));
    assert.ok(Math.hypot(256*(uv.getX(a)-uv.getX(b)),384*(uv.getY(a)-uv.getY(b)))<14);
  }
  geometry.dispose();
});
