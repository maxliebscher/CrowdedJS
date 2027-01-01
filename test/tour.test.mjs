import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Texture, Vector3 } from 'three';
import { poseVertex } from 'crowdedjs';
import { createTour, sizes, views } from '../demo/tour.js';
import { flowers, legReach, maxCount, nearCount } from '../demo/flight.js';
import { monarch } from '../demo/wing.js';
import { lookAround, valleyCamera } from '../demo/camera.js';

function advance(tour,frames) {
  for (let frame=0;frame<frames;frame++) tour.advance(1/30);
}

test('the unattended tour wraps, then manual navigation owns the view',()=>{
  const tour=createTour(1.7);
  for (const [i,view] of views.entries()) {
    assert.equal(tour.index,i);
    assert.ok(tour.automatic);
    tour.advance(view.duration);
  }
  assert.equal(tour.index,0);
  tour.select(-1);
  assert.equal(tour.index,4);
  tour.select(5);
  assert.equal(tour.index,0);
  advance(tour,185);
  assert.equal(tour.index,0);
  assert.ok(!tour.automatic && tour.flock.time>6);
});

test('the tracking shot starts on approach and keeps both wings and the landing in frame',()=>{
  const models=monarch(new Texture());
  const model=models.feeding, point=new Vector3(), up=new Vector3(0,1,0);
  for(const aspect of [.39,.54,1,1.9,3.8]) {
    const tour=createTour(aspect);
    const camera=valleyCamera(aspect);
    tour.select(1);
    const {flock}=tour, b=flock.flies[0], pose={};
    const initial=b.y;
    assert.ok(initial-flowers[0][1]>.35 && b.rest>0 && b.rest<.2);
    let landed=false;
    for(let i=0;i<175;i++) {
      tour.camera(camera);
      camera.updateMatrixWorld();
      for (const x of [-1,1]) {
        point.set(x,1,1).unproject(camera);
        assert.ok(point.z < -195, 'the backdrop must reach both top corners');
      }
      flock.figures[0].motion.sample(flock.time,pose,{id:0});
      for (const part of model.levels[0].parts.slice(-2)) {
        for(let vertex=0;vertex<part.geometry.attributes.position.count;vertex++) {
          poseVertex(model,part,vertex,pose,point).multiplyScalar(b.size).applyAxisAngle(up,b.heading).add(b);
          if (b.rest===1) assert.ok(point.y>b.y-b.size*legReach+.012-b.dip*.012/flowers[0][1]);
          point.project(camera);
          assert.ok(Math.max(Math.abs(point.x),Math.abs(point.y))<.94, `wing cropped at ${aspect}, frame ${i}`);
        }
      }
      if(b.rest===1 && b.fold>.9) landed=true;
      tour.advance(1/30);
    }
    assert.ok(landed && initial-b.y>.2);
  }
  for(const model of Object.values(models)) model.dispose();
});

test('the startle is already visible and travels from left to right on phone and desktop',()=>{
  for(const aspect of [.44,1.8]) {
    const tour=createTour(aspect);
    tour.select(2);
    const near=tour.flock.flies.slice(0,nearCount);
    function front() {
      const current=near.filter(b=>b.flash>.18);
      assert.ok(current.length>5 && near.some(b=>b.via>=0));
      return current.reduce((sum,b)=>sum+b.x,0)/current.length;
    }
    const left=front();
    advance(tour,24);
    assert.ok(left<0 && front()>left+.7);
  }
});

test('the distant shot keeps the full flight intact and the sun in view',()=>{
  const tour=createTour(1.6);
  tour.select(3);
  assert.equal(tour.count,maxCount);
  tour.advance(1/30);
  const state=tour.flock.flies.map(b=>[b.x,b.y,b.z,b.clock]);
  const camera=valleyCamera(1.6);
  tour.camera(camera);
  const eye=camera.position.clone();
  tour.select(4);
  assert.equal(tour.count,maxCount);
  assert.ok(tour.flock.flies.every((b,i)=>state[i][0]===b.x && state[i][1]===b.y && state[i][2]===b.z && state[i][3]===b.clock));
  for (const aspect of [.39,.5,1,1.77,3.8]) {
    camera.aspect=aspect;
    camera.updateProjectionMatrix();
    tour.camera(camera);
    camera.updateMatrixWorld();
    assert.ok(eye.distanceTo(camera.position)>25);
    const sun=new Vector3(23.95,30.96,-195).project(camera);
    assert.ok(Math.max(Math.abs(sun.x),Math.abs(sun.y))<.78);
  }
});

test('population changes ease in both directions and tolerate a second selection mid-flight',()=>{
  const tour=createTour(1);
  assert.equal(sizes.length,4);
  tour.setCount(maxCount);
  tour.advance(.1);
  const half=tour.scale[maxCount-1];
  assert.ok(half>0 && half<1);
  tour.setCount(sizes[0]);
  assert.equal(tour.scale[maxCount-1],half);
  advance(tour,10);
  assert.equal(tour.active,sizes[0]);
  assert.equal(tour.scale[maxCount-1],0);
  assert.equal(tour.scale[0],1);
  assert.ok(!tour.automatic);
});

test('reduced motion provides stills of each event without unattended cuts',()=>{
  const tour=createTour(.5,true);
  tour.select(1);
  assert.equal(tour.flock.flies[0].rest,1);
  tour.select(2);
  assert.ok(tour.flock.flies.some(b=>b.flash>0));
  const before=tour.flock.time;
  tour.advance(10);
  assert.equal(tour.index,2);
  assert.equal(tour.flock.time,before);
  tour.setCount(maxCount);
  assert.equal(tour.active,maxCount);
  assert.equal(tour.scale[maxCount-1],1);
});

test('looking around is limited, stays above the grass and glides back', () => {
  const look=lookAround(), camera=valleyCamera(1.7);
  look.drag(40,40);
  for(let i=0;i<60;i++) look.update(1/60);
  assert.ok(Math.abs(look.yaw)<=.15 && Math.abs(look.pitch)<=.1 && look.yaw<-.1);
  look.drag(0,-40);
  for(let i=0;i<60;i++) look.update(1/60);
  assert.ok(look.pitch<=0);
  camera.position.set(0,.5,3);
  camera.lookAt(0,1.5,0);
  look.apply(camera,3);
  assert.ok(camera.position.y>=.35 && camera.position.x!==0);
  for(let i=0;i<360;i++) look.update(1/60);
  assert.ok(look.yaw===0 && look.pitch===0 && !look.moving);
});
