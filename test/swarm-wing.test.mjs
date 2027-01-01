import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { poseVertex } from 'crowdedjs';
import { createTake, count, filmCamera } from '../demo/film-track.js';
import { valleyCamera } from '../demo/camera.js';
import { flightCrowd } from '../demo/stage.js';
import { scales, width, resolution, layerOffset } from '../demo/scales.js';
import { tileHeight, tileWidth, wingAtlas } from '../demo/swarm-wing.js';

test('both atlas faces match the hero, including the order at the overlap',()=>{
  const maps=scales(),atlas=wingAtlas(maps);
  const {data}=atlas.image;
  assert.ok(atlas.generateMipmaps);
  assert.equal(atlas.image.width,2*tileWidth);
  assert.equal(atlas.image.height,2*tileHeight);
  // Compare in linear space against the full resolution texels, including
  // narrow black ribs and cream spots, not just the overall area of orange.
  const linear=Array.from({length:256},(_,i)=>i<11?i/3294.6:((i/255+.055)/1.055)**2.4);
  const source=maps.pigment;
  let overlap=0,worn=0,opaque=0;
  for(let y=0;y<tileHeight;y++) for(let x=0;x<tileWidth;x++) {
    const at=(y*2*tileWidth+x)*4;
    const lower=at+tileWidth*4;
    const nick=at+tileWidth*tileHeight*8;
    if(data[nick+3]!==data[at+3]) {
      assert.equal(data[nick+3],0);
      worn++;
    }
    if(Math.abs(data[lower]-data[at])>100) overlap++;
    if(x%3 || y%3) continue;
    for(const side of [0,1]) {
      const pixel=side?lower:at,expected=[0,0,0];
      let cover=0;
      for(let v=0;v<resolution;v++) for(let u=0;u<resolution;u++) {
        const i=((y*resolution+v)*width+x*resolution+u)*4;
        const f=y<240?i:-1,h=y>=144?i+layerOffset*resolution*width*4:-1;
        let remaining=1;
        for(const k of side?[h,f]:[f,h]) if(k>=0) {
          const a=remaining*source[k+3]/255;
          for(let c=0;c<3;c++) expected[c]+=a*linear[source[k+c]];
          remaining-=a;
        }
        cover+=1-remaining;
      }
      assert.ok(Math.abs(data[pixel+3]/255-cover/resolution**2)<.002);
      if(cover>0) for(let c=0;c<3;c++) assert.ok(Math.abs(linear[data[pixel+c]]-expected[c]/cover)<.005);
      if(cover===resolution**2) opaque++;
    }
  }
  assert.ok(overlap>100 && opaque>9000);
  assert.ok(worn>40 && worn<500);
  atlas.dispose();
});

test('one opaque model per flight throughout an exposure, even at the detail switch',()=>{
  const take=createTake(),camera=valleyCamera(16/9);
  const {crowd,update}=flightCrowd(take,true,new Vector3(.118,.145,-.982));
  for(const mesh of crowd.object.children) {
    assert.ok(!mesh.material.transparent && mesh.material.opacity===1 && mesh.material.depthWrite);
    assert.ok(new Set(Object.values(mesh.geometry.attributes).map(a=>a.data??a)).size<=8);
  }
  const full=id=>crowd.figures[count+id].visible;
  for(const frame of [30,432,490,900]) {
    take.sample(frame);
    filmCamera(camera,frame);
    update(camera,count);
    assert.equal(crowd.figures.filter(f=>f.visible).length,count);
    assert.ok(full(3));
    assert.ok(crowd.stats.triangles<427230);
    assert.ok(crowd.object.children.filter(m=>m.count).length<=11);
    if(frame!==490) continue;
    for(const id of [10,25,79]) {
      assert.ok(full(id));
      assert.equal(crowd.figures[count+id].model,crowd.figures[count+3].model);
    }
    const b=take.flies[10];
    const center=new Vector3().copy(b).project(camera);
    assert.ok(Math.abs(center.y)>.8 && Math.abs(center.x)<.4);
    // Project even the transparent corners of the two posed membranes.
    const f=crowd.figures[count+10],model=f.model.baked,pose={};
    f.motion.sample(take.time,pose,f);
    const up=new Vector3(0,1,0);
    let left=Infinity,right=-Infinity;
    for(const part of model.levels[0].parts.slice(-2)) {
      for(let k=0;k<part.geometry.attributes.position.count;k++) {
        poseVertex(model,part,k,pose,center).multiplyScalar(f.scale)
          .applyAxisAngle(up,b.heading).add(b).project(camera);
        left=Math.min(left,center.x);
        right=Math.max(right,center.x);
      }
    }
    assert.ok((right-left)/2<.25);
    b.z-=2;
    update(camera,count,undefined,false);
    assert.ok(full(10) && !crowd.figures[10].visible);
    update(camera,count);
    assert.ok(!full(10) && crowd.figures[10].visible);
  }
  crowd.dispose();
});
