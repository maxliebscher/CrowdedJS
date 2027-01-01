import { PerspectiveCamera, Texture, Vector3 } from 'three';
import { poseVertex } from 'crowdedjs';
import { monarch } from '../demo/wing.js';
import { placeCamera } from '../demo/camera.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swarm, nearCount, legReach, flowers } from '../demo/flight.js';

const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

test('both wing surfaces stay on opposite sides of the thorax through folds and banks', () => {
  const models = monarch(new Texture());
  for (const model of Object.values(models)) {
    const [left, right] = model.levels[0].parts.slice(-2);
    const count = left.geometry.attributes.position.count;
    const tip = left.geometry.attributes.uv;
    const back = Array.from({length:count}, (_,i)=>i).find(i=>tip.getX(i)===0 && tip.getY(i)===0);
    const l = new Vector3(), r = new Vector3(), axis = new Vector3(), spine = new Vector3();
    for (let frame = 0; frame <= 60; frame++) {
      for (const mix of [0, .5, 1]) {
        const pose = {clip:'left', time:frame/60, clipB:'right', timeB:frame/60, mix};
        if (model === models.feeding && frame > 27) {
          pose.clipB = 'settle';
          pose.timeB = (frame-27)/33;
        }
        // Measure perpendicular to the hinge line, which tilts during a landing.
        poseVertex(model, left, 0, pose, l);
        poseVertex(model, right, 0, pose, r);
        axis.subVectors(r,l);
        poseVertex(model, left, back, pose, r);
        spine.subVectors(r,l).normalize();
        axis.addScaledVector(spine,-axis.dot(spine)).normalize();
        for (let i=0; i<count; i++) {
          poseVertex(model, left, i, pose, l);
          poseVertex(model, right, i, pose, r);
          assert.ok(l.dot(axis)<-.015 && r.dot(axis)>.015, `wing crossing at frame ${frame}`);
          assert.ok(Math.max(l.length(), r.length()) < 1.26);
        }
      }
    }
    model.dispose();
  }
});

test('ten seconds of continuous flight, landings and swept foreground clearance', () => {
  const count=320;
  const {flies,step,figures}=swarm(count);
  step(0,count);
  const initial=structuredClone(flies);
  const previous=structuredClone(flies);
  let minGap=Infinity, ground=Infinity, landings=0, takeoffs=0;
  let travel=0, moved=0, beats=0, turns=0;
  const groupDistances=[];
  const intervals=600;
  for(let frame=1;frame<=intervals;frame++) {
    step(10/intervals,count);
    if(frame===180) moved=flies.filter((b,i)=>distance(b,initial[i])>.1).length;
    if(frame%180===0 || frame===1) {
      const centres=[0,1,2,3].map(g=>{
        const group=flies.slice(flowers.length,nearCount).filter(f=>f.group===g);
        return group.reduce((c,b)=>({x:c.x+b.x/group.length,y:c.y+b.y/group.length,z:c.z+b.z/group.length}),{x:0,y:0,z:0});
      });
      groupDistances.push(distance(centres[0],centres[2]));
    }
    for(let i=0;i<nearCount;i++) {
      const a=flies[i], p=previous[i];
      travel+=distance(a,p);
      ground=Math.min(ground,a.y-a.size*1.22);
      if(a.rest===1 && p.rest!==1) landings++;
      if(a.rest!==1 && p.rest===1) takeoffs++;
      if(Math.floor(a.clock/.45)>Math.floor(p.clock/.45)) beats++;
      if((a.bank-.5)*(p.bank-.5)<0) turns++;
      for(let j=0;j<i;j++) {
        const b=flies[j], q=previous[j];
        const x=p.x-q.x,y=p.y-q.y,z=p.z-q.z;
        const dx=a.x-b.x-x,dy=a.y-b.y-y,dz=a.z-b.z-z;
        const u=Math.max(0,Math.min(1,-(x*dx+y*dy+z*dz)/(dx*dx+dy*dy+dz*dz||1)));
        minGap=Math.min(minGap,Math.hypot(x+dx*u,y+dy*u,z+dz*u)-1.22*(a.size+b.size));
      }
    }
    flies.slice(0,nearCount).forEach((b,i)=>Object.assign(previous[i],b));
  }
  console.log({moved,beats,turns,landings,takeoffs,travel,minGap,ground,groupDistances});
  assert.ok(moved>300 && beats>1000 && turns>300);
  assert.ok(landings>=5 && takeoffs>=5 && minGap>0 && ground>0);
  assert.ok(groupDistances[1]>groupDistances[0]+1 && groupDistances[2]<groupDistances[1]-1);
  const poses=new Set();
  figures.forEach(({motion},id)=>{
    const out={};
    motion.sample(10,out,{id});
    poses.add([out.time,out.mix].join('/'));
  });
  assert.equal(poses.size,count);
});

test('both impulses have staggered arrivals, neighbour relays and separation', () => {
  const {flies,step,signal}=swarm(320);
  step(0,320);
  for(const scare of [false,true]) {
    signal(.23,1.48,scare);
    const near=flies.slice(0,nearCount);
    const times=near.map(b=>b.arrival);
    const relays=near.filter(b=>b.via>=0);
    console.log({scare,relays:relays.length,spread:Math.max(...times)-Math.min(...times)});
    assert.ok(relays.length>0 && Math.max(...times)-Math.min(...times)>.3);
    for(const b of relays) assert.ok(b.arrival>near[b.via].arrival);
    for(let frame=0;frame<240;frame++) {
      step(1/60,320);
      for(let i=0;i<near.length;i++) {
        const b=near[i];
        assert.ok(b.y>1.22*b.size);
        for(let j=0;j<i;j++) assert.ok(distance(b,near[j])>1.22*(b.size+near[j].size));
      }
    }
  }
});

test('close neighbours drift apart in phase within two wing beats',()=>{
  const {flies,reset,step}=swarm(nearCount);
  reset(1.32,nearCount);
  const aligned=new Uint16Array(nearCount*nearCount);
  let longest=0;
  for(let frame=0;frame<900;frame++) {
    step(1/30,nearCount);
    for(let i=1;i<nearCount;i++) for(let j=0;j<i;j++) {
      const a=flies[i], b=flies[j], k=i*nearCount+j;
      const beats=(a.clock-b.clock)/.45;
      if(a.rest<.5 && b.rest<.5 && Math.abs(beats-Math.round(beats))<.055 && distance(a,b)<.64) {
        longest=Math.max(longest,++aligned[k]);
      } else aligned[k]=0;
    }
  }
  assert.ok(longest<27, `two neighbours in step for ${longest} samples`);
});

test('repeated gather and scatter taps never jump a full wingspan between pictures',()=>{
  const {flies,signal,step}=swarm(nearCount);
  step(0,nearCount);
  const previous=flies.map(({x,y,z})=>({x,y,z}));
  for(let frame=0;frame<320;frame++) {
    if(frame%13===0) signal(1.8*Math.sin(frame),1.78+Math.cos(frame),frame%26===0);
    step(1/60,nearCount);
    step(1/60,nearCount);
    for(let i=0;i<nearCount;i++) {
      const a=flies[i], p=previous[i];
      assert.ok(distance(a,p)<2*a.size, `jump at frame ${frame} for butterfly ${i}`);
      p.x=a.x; p.y=a.y; p.z=a.z;
    }
  }
});

test('even at full size every butterfly has its own wing beat and takes its own path',()=>{
  for(const n of [10,96,97,144,145,192,320,12000]) {
    const {figures,flies,step}=swarm(n);
    step(0,n);
    const groups=new Map();
    figures.forEach(({motion},id)=>{
      const out={};
      motion.sample(0,out,{id});
      const key=[out.time%.45,out.mix].join('/');
      groups.set(key,(groups.get(key)??0)+1);
    });
    const individual=[...groups.values()].filter(size=>size===1).length;
    assert.equal(individual,n);
    const before=flies.map(b=>[b.x,b.y,b.z,b.clock]);
    step(1/60,n);
    assert.ok(flies.every((b,i)=>b.x!==before[i][0] || b.y!==before[i][1] || b.z!==before[i][2]));
    assert.ok(flies.every((b,i)=>b.rest===1 || b.clock!==before[i][3]));
  }
});

test('the leg tips follow the loaded flower and the closing clip takes time',()=>{
  const {step,flies,figures}=swarm(10);
  let loaded=0, closing=0;
  step(0,10);
  for(let i=1;i<=600;i++){
    step(1/60,10);
    const a=flies[0], out={};
    figures[0].motion.sample(i/60,out,{id:0});
    if(a.rest===1){
      assert.equal(out.clipB,'settle');
      assert.equal(out.mix,1);
      assert.ok(Math.abs(out.y-legReach*a.size-(flowers[0][1]-a.dip))<1e-6);
      if(a.dip>.02) loaded++;
      if(out.timeB>.05 && out.timeB<.95) closing++;
    }
  }
  assert.ok(loaded>35 && closing>30);
});

test('one physical size and a deep flight volume without a common height floor',()=>{
  const {flies,figures,step}=swarm(12000);
  assert.equal(new Set(figures.map(f=>f.scale)).size,1);
  step(0,12000);
  const far=flies.slice(nearCount);
  const heights=far.map(b=>b.y), depths=far.map(b=>b.z);
  assert.ok(Math.max(...depths)-Math.min(...depths)>90);
  assert.ok(Math.max(...heights)-Math.min(...heights)>25);
  const bins=new Map();
  for(const height of heights) {
    const bin=Math.floor(height*10);
    bins.set(bin,(bins.get(bin)||0)+1);
  }
  assert.ok(Math.max(...bins.values())<far.length*.025);
});

test('phone framing keeps at least 150 centres in the frustum through the camera limits',()=>{
  const count=320;
  const flock=swarm(count);
  const camera=new PerspectiveCamera(49,390/844,.05,280);
  const point=new Vector3(), sample={};
  flock.resize(camera.aspect);
  let lowest=count;
  for(let i=0;i<=600;i++){
    const t=i/60;
    flock.step(i?1/60:0,count);
    if(i%10) continue;
    for(const yaw of [-1,0,1]) for(const pitch of [-1,0,1]){
      placeCamera(camera,t,yaw,pitch);
      camera.updateMatrixWorld();
      let inView=0;
      for(let id=0;id<count;id++){
        flock.figures[id].motion.sample(t,sample,{id});
        point.copy(sample).project(camera);
        if(Math.max(Math.abs(point.x),Math.abs(point.y),Math.abs(point.z))<=1) inView++;
      }
      lowest=Math.min(lowest,inView);
    }
  }
  console.log({lowest});
  assert.ok(lowest>=150);
});
