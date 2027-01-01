import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import * as T from 'three';
import { createPlantGeometry } from 'weedsjs/geometry';
import { createGrounds, getSurface } from 'groundsjs';
import { createWeather } from 'allweatherjs/weather';
import { createRandom } from 'crowdedjs';
import { flowers } from '../../demo/flight.js';
import { nearbyHeads, perchHead } from './blossoms.mjs';
import { meadowEdge } from '../../demo/backdrop.js';

const { max, min, sin, cos } = Math;
const earth = getSurface('tilth');
const ground = createGrounds({
  height: (x,z) => max(0,-z)*(.046+.032*cos(.55*x+z*.27))+
    earth.swell(x,z)+earth.depth(x,z),
});

const {sun} = createWeather({hour:18.06, north:85}).update(0,{x:0,y:0,z:0});
const azimuth = Math.atan2(sun.x,sun.z);

export function landingFlower(i,angle) {
  const hosts=['oxeyeDaisy','oxeyeDaisy','thistle','brownKnapweed','oxeyeDaisy','oxeyeDaisy'];
  const flower=createPlantGeometry(hosts[i],{variant:i%3,maturity:.64+i*.038,lod:'near'});
  flower.rotateY(angle);
  return perchHead(flower,hosts[i]!=='oxeyeDaisy',i,flowers[i],ground);
}

export async function bakeMeadow(dir) {
  const random=createRandom(515);
  const manifest={sun,batches:[]};
  const buffers=[];
  let offset=0;
  function pack(array){
    const padding=(4-offset%4)%4;
    buffers.push(Buffer.alloc(padding), Buffer.from(array.buffer,array.byteOffset,array.byteLength));
    offset+=padding+array.byteLength;
    return [offset-array.byteLength,array.length];
  }
  function batch(geometry, placements, perch=-1, casts=true) {
    const {position:p,color,normal,transmission,organ,uv}=geometry.attributes;
    geometry.computeBoundingBox();
    const {min:lo,max:hi}=geometry.boundingBox;
    if (p.count>65536) throw new Error('Plant exceeds 16-bit index range');
    const normals=new Int8Array(p.count*3);
    // Reserve headroom for backlit petals in the normalized byte colours.
    const glint=[.48,.21,.067];
    const channels=perch>=0?4:3;
    const points=new Float32Array(p.count*3), colors=new Uint8Array(p.count*channels);
    for(let i=0;i<p.count;i++) {
      // Encode the fixed sunset in the thin tissue supplied by WeedsJS.
      const level=(p.getY(i)-lo.y)/(hi.y-lo.y);
      const petal=organ?.getX(i)===3;
      const thin=transmission?.getX(i)??0;
      const tip=petal ? .57+.43*uv.getY(i) : level**4;
      const rim=thin*tip;
      if(channels===4) colors[i*4+3]=Math.round(255*(petal?1-.06*rim:1));
      const base=.105+.65*level*level;
      const tint=[base+rim*3.4,base+rim*1.69,base+rim*.94];
      for(let j=0;j<3;j++) {
        points[i*3+j]=p.getComponent(i,j);
        normals[i*3+j]=Math.round(127*normal.getComponent(i,j));
        const value=color?.getComponent(i,j)??1;
        colors[i*channels+j]=Math.round(255*min(1,max(0,(value*tint[j]+rim**3*glint[j])/3)));
      }
    }
    manifest.batches.push({perch,casts,channels,position:pack(points),color:pack(colors),
      normal:pack(normals), index:pack(Uint16Array.from(geometry.index.array)),plants:pack(Float32Array.from(placements))});
  }
  const soil=new T.PlaneGeometry(44,23,176,92).rotateX(-Math.PI/2).translate(0,0,-6);
  const surface=soil.attributes.position;
  for(let i=0;i<surface.count;i++) {
    const x=surface.getX(i), z=surface.getZ(i);
    const outer=max(0,(Math.abs(x)-14)/8);
    surface.setX(i,x+Math.sign(x)*outer*(meadowEdge(z)-22));
  }
  ground.apply(soil,{absolute:true});
  // Taper the far edge below the last grass roots.
  for(let i=0;i<surface.count;i++) {
    surface.setY(i,surface.getY(i)-max(0,-surface.getZ(i)-14)*.48);
  }
  soil.computeVertexNormals();
  batch(soil,[]);

  flowers.forEach((_,i)=>batch(landingFlower(i,azimuth+random.signed()*.7),[],i));

  // Fill the grazing-angle views with the same inexpensive grass templates.
  // A separate seed leaves the existing meadow and perches undisturbed.
  const borders=[[],[],[]], edgeRandom=createRandom(186);
  for(let z=4.62;z>=-17.5;) {
    const spacing=.27+.011*(4.62-z);
    for(let x=z< -15.8 ? 0 : 5.6-z-.45;x<=meadowEdge(z)+spacing;x+=spacing) {
      for(const side of [-1,1]) {
        const u=(x+edgeRandom.signed()*.43*spacing)*side;
        const v=z+edgeRandom.signed()*.43*spacing;
        const y=ground.at(u,v)-max(0,-v-14)*.48;
        const h=edgeRandom.range(.48,.84)*(.96+.12*sin(4*u+v*.7));
        borders[edgeRandom.int(3)].push([u,y,v,edgeRandom()*6.28,h]);
      }
    }
    z-=spacing;
  }
  // One template per species, development stage and viewing band.
  function patch(species,variant,lod,maturity,count,front,back,low,high,edge=[]) {
    const plant=createPlantGeometry(species,{variant,lod,maturity});
    const placements=[], near=[];
    const detailed=['oxeyeDaisy','chamomile','yarrow'].includes(species);
    const grass=species==='meadow'||species==='hay';
    for(let i=0;i<count;i++){
      const z=front+(back-front)*random(), x=random.signed()*(5.6-z);
      const h=random.range(low,high)*(.96+.12*sin(x*4+z*.7));
      const scale=h/plant.boundingBox.max.y;
      const yaw=grass?random()*6.28:azimuth+random.signed()*1.34;
      if(!grass && flowers.some(([u,,v])=>Math.hypot(x-u,z-v)<.21)) continue;
      const group=detailed && z>1.3 && Math.abs(x)<3.05 ? near : placements;
      group.push([x,ground.at(x,z),z,yaw,scale]);
    }
    for(const [x,y,z,yaw,h] of edge) placements.push([x,y,z,yaw,h/plant.boundingBox.max.y]);
    // Let the tall herbs and seed heads cast across the lower canopy.
    placements.sort((a,b)=>b[2]-a[2]);
    if(placements.length) batch(plant,placements.flat(),-1,species!=='meadow');
    if(near.length) batch(nearbyHeads(plant,species,variant),near.flat());
  }
  for(let i=0;i<3;i++) {
    patch('meadow',i,'mid',.24+i*.16,1800,4.52,-.7,.26,.56);
    patch('meadow',i,'far',.33+i*.17,2100,-.7,-16,.38,.79,borders[i]);
    patch('hay',i,'far',.48+i*.13,230,3.8,-12,.47,.88);
  }
  const species=['oxeyeDaisy','cornflower','chamomile','poppy','brownKnapweed','greatBurnet','yarrow'];
  for(const name of species) {
    patch(name,0,'mid',.46,7,3.49,1,.39,.69);
    patch(name,1,'near',.68,6,3.44,1.3,.52,.86);
    patch(name,2,'far',.72,54,1.3,-13,.45,1.04);
  }
  patch('redClover',1,'mid',.59,32,3.6,.2,.26,.42);
  patch('oxeyeDaisy',2,'mid',.68,55,2.4,-6,.69,1.04);
  patch('poppy',1,'mid',.61,38,2.6,-7,.67,.95);
  // A low, staggered understory covers the spaces between tall clumps.
  patch('meadow',2,'far',.35,950,3.8,-1.3,.22,.38);
  const header=Buffer.from(JSON.stringify(manifest));
  const prefix=Buffer.alloc(Math.ceil((header.length+4)/4)*4);
  prefix.writeUInt32LE(header.length);
  header.copy(prefix,4);
  await writeFile(dir+'/meadow.bin',gzipSync(Buffer.concat([prefix,...buffers])));
}
