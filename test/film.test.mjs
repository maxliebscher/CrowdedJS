import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { Box3, Matrix4, Texture, Vector3 } from 'three';
import { poseVertex } from 'crowdedjs';
import { bakeMeadow } from '../tools/bake/meadow.mjs';
import { flowers, nearCount } from '../demo/flight.js';
import { monarch } from '../demo/wing.js';
import { valleyCamera } from '../demo/camera.js';
import { capture } from '../demo/film.js';
import { count, createTake, filmCamera, focusWeight, frames, fps, nameOpacity } from '../demo/film-track.js';

test('dolly, head and zoom have continuous velocity through the seam',()=>{
  const camera=valleyCamera(16/9);
  const positions=[],directions=[],angles=[];
  for(let i=0;i<frames;i++) {
    filmCamera(camera,i);
    positions.push(camera.position.clone());
    directions.push(camera.getWorldDirection(new Vector3()));
    angles.push(camera.fov);
    assert.ok(camera.position.z>=3.97 && camera.position.z<=5.32);
    assert.ok(camera.fov>=28 && camera.fov<=49.001);
  }
  filmCamera(camera,frames);
  assert.ok(camera.position.distanceTo(positions[0])<1e-8);
  assert.ok(camera.getWorldDirection(new Vector3()).distanceTo(directions[0])<1e-8);
  assert.equal(camera.fov,angles[0]);
  const velocity=a=>a.map((p,i)=>a[(i+1)%frames].clone().sub(p).multiplyScalar(fps));
  const move=velocity(positions), turn=velocity(directions);
  const zoom=angles.map((a,i)=>(angles[(i+1)%frames]-a)*fps);
  for(let i=0;i<frames;i++) {
    const j=(i+1)%frames;
    assert.ok(move[i].length()<.81 && turn[i].length()<.31 && Math.abs(zoom[i])<10);
    assert.ok(move[i].distanceTo(move[j])*fps<.85,'travel acceleration at '+i);
    assert.ok(turn[i].distanceTo(turn[j])*fps<.46,'turn acceleration at '+i);
    assert.ok(Math.abs(zoom[i]-zoom[j])*fps<10,'zoom acceleration at '+i);
  }
});

test('the picture moves in every sliding three-second window',()=>{
  // Project landmarks at several depths. Count motion only within the
  // picture; a fast off-screen pass cannot carry an otherwise static shot.
  const camera=valleyCamera(16/9);
  const landmarks=[new Vector3(24,31,-195),new Vector3(-55,22,-195),
    ...flowers.map(f=>new Vector3(...f)),new Vector3(0,1,-.4)];
  const pictures=[];
  for(let i=0;i<frames;i++) {
    filmCamera(camera,i);
    pictures.push(landmarks.map(p=>{
      const v=p.clone().project(camera);
      return new Vector3(Math.min(1,Math.max(-1,v.x))*.5,Math.min(1,Math.max(-1,v.y))*9/32,0);
    }));
  }
  for(let i=0;i<frames;i++) {
    let motion=0;
    for(let dt=15;dt<=fps*3;dt+=15) {
      const picture=pictures[(i+dt)%frames];
      for(let j=0;j<picture.length;j++) motion=Math.max(motion,picture[j].distanceTo(pictures[i][j]));
    }
    assert.ok(motion>.10,'less than a tenth of a screen at '+i);
  }
});

test('the lens clears the actual plant volumes, including the uncompressed flower',async()=>{
  const dir=await mkdtemp('.film-');
  let bytes;
  try {
    await bakeMeadow(dir);
    bytes=gunzipSync(await readFile(dir+'/meadow.bin'));
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
  const length=bytes.readUInt32LE(0), base=Math.ceil((4+length)/4)*4;
  const {batches}=JSON.parse(bytes.toString('utf8',4,length+4));
  const data=([offset,n])=>new Float32Array(bytes.buffer,bytes.byteOffset+base+offset,n);
  const transform=new Matrix4(), boxes=[];
  const camera=valleyCamera(16/9);
  const region=new Box3();
  for(let i=0;i<frames;i++) {
    filmCamera(camera,i);
    region.expandByPoint(camera.position);
  }
  region.expandByScalar(.5);
  for(const b of batches.slice(1)) {
    const box=new Box3().setFromArray(data(b.position));
    if(b.perch>=0) {
      box.translate(new Vector3(...flowers[b.perch]));
      boxes.push(box);
    } else {
      const plants=data(b.plants);
      for(let i=0;i<plants.length;i+=5) {
        transform.makeRotationY(plants[i+3]).scale(new Vector3().setScalar(plants[i+4]))
          .setPosition(plants[i],plants[i+1],plants[i+2]);
        const world=box.clone().applyMatrix4(transform);
        if(region.intersectsBox(world)) boxes.push(world);
      }
    }
  }
  let nearest=Infinity;
  for(let i=0;i<frames;i++) {
    filmCamera(camera,i);
    for(const box of boxes) nearest=Math.min(nearest,box.distanceToPoint(camera.position));
  }

  assert.ok(nearest>.18 && nearest<.5);
});

// Landmarks inside the painted margins in wing.js, not the corners of
// the transparent plane. Interpolate on the same 8x5 curved triangle grid.
const outline=[[5,180],[70,113],[166,46],[225,26],[245,49],[237,110],
  [202,183],[173,213],[192,256],[163,320],[115,349],[66,342],[37,311],[17,257]];
function width(model,pose,scale,camera) {
  const vertices=Array.from({length:54},()=>new Vector3());
  const up=new Vector3(0,1,0),p=new Vector3();
  let left=1,right=-1;
  for(const wing of model.levels[0].parts.slice(-2)) {
    for(const [i,v] of vertices.entries()) {
      poseVertex(model,wing,i,pose,v).multiplyScalar(scale).applyAxisAngle(up,pose.heading).add(pose);
      p.copy(v).project(camera);
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y))<.97,'lead wing clipped');
    }
    for(const [x,y] of outline) {
      const u=x/32,v=y*5/384,i=Math.floor(u)+9*Math.floor(v);
      const s=u%1,t=v%1;
      if(s+t<=1) p.copy(vertices[i]).multiplyScalar(1-s-t)
        .addScaledVector(vertices[i+1],s).addScaledVector(vertices[i+9],t);
      else p.copy(vertices[i+10]).multiplyScalar(s+t-1)
        .addScaledVector(vertices[i+1],1-t).addScaledVector(vertices[i+9],1-s);
      p.project(camera);
      left=Math.min(left,p.x);
      right=Math.max(right,p.x);
    }
  }
  return (right-left)/2;
}

test('one flight: tracking size, lens passes, sun opening and loop continuity',()=>{
  const take=createTake(), camera=valleyCamera(16/9);
  const models=monarch(new Texture()), pose={};
  const start=take.flies.map(b=>({...b}));
  const last=take.flies.map(()=>new Vector3()), velocity=last.map(p=>p.clone());
  const point=new Vector3(), delta=new Vector3(), sun=new Vector3();
  const widths=[],crossings=new Set(), occupancy=[];
  let nearest=Infinity;
  assert.equal(take.flies.length,3600);
  assert.equal(start[3].rest,1);
  take.sample(-2);
  for(let i=-2;i<=frames;i++) {
    if(i!==-2) take.advance();
    filmCamera(camera,i);
    sun.set(24,31,-195).project(camera);
    const hero=take.flies[3];
    const distance=camera.position.distanceTo(hero);
    let covered=0;
    for(let id=0;id<count;id++) {
      const b=take.flies[id],prev=last[id];
      const depth=point.copy(b).distanceTo(camera.position);
      nearest=Math.min(nearest,depth);
      if(i>=0) {
        delta.subVectors(point,prev);
        if(delta.length()>depth*.09 || (id<nearCount && delta.length()>.09)) assert.fail('jump at '+i);
        if(delta.distanceTo(velocity[id])>depth*.006) assert.fail('speed step at '+i);
        const beats=(b.clock-prev.clock)/.45;
        if(Math.abs(beats-Math.round(beats))>.09) assert.fail('wing phase jump at '+i);
        if(Math.abs(b.bank-prev.bank)>.12) assert.fail('bank jump at '+i);
      }
      velocity[id].subVectors(point,prev);
      prev.copy(point);
      prev.clock=b.clock;
      prev.bank=b.bank;
      if(i===frames) {
        const first=start[id];
        assert.ok(point.distanceTo(first)<1e-7);
        for(const key of ['clock','heading','bank','fold','rest','dip','flash']) {
          assert.ok(Math.abs(b[key]-first[key])<1e-7,key+' at the loop');
        }
      }
      if(id!==3 && depth<Math.min(.72,distance-.16)) {
        point.project(camera);
        if(Math.max(Math.abs(point.x),Math.abs(point.y))<.75) crossings.add(id);
      }
      if(i>=fps*10 && i<=fps*14) {
        point.project(camera);
        if(((point.x-sun.x)*16/9)**2+(point.y-sun.y)**2<.29**2) covered++;
      }
    }
    if(i<0) continue;
    occupancy.push(covered);
    take.figures[3].motion.sample(take.time,pose,{id:3});
    widths.push(width(models.feeding,pose,hero.size,camera));
  }
  for(const entry of Object.values(models)) entry.dispose();
  const chase=widths.slice(2*fps,6*fps);
  assert.ok(nearest>.35);
  assert.ok(crossings.size>=7);
  const mean=chase.reduce((a,b)=>a+b)/chase.length;
  assert.ok(mean>.23 && mean<.30);
  // Allow foreshortening at the top of the wing beat.
  assert.ok(chase.filter(w=>w>=.19 && w<=.34).length>chase.length*.9);
  assert.ok(Math.min(...chase)>.15 && Math.max(...chase)<.34);
  assert.ok(widths[12*fps]<.06 && widths[17*fps]>.18);
  assert.ok(occupancy[12*fps]<Math.min(occupancy[10*fps],occupancy[14*fps])*.25);
});

test('only sequential complete frames are exposed after the preflight fence',async()=>{
  let complete, submissions=0, presented=0;
  const queue={onSubmittedWorkDone() {
    submissions++;
    return new Promise(resolve=>{complete=resolve;});
  }};
  let ready=false;
  const pending=capture((i,visible)=>{
    assert.equal(i,presented);
    if(visible) presented++;
  },queue).then(controller=>{ready=true;return controller;});
  await Promise.resolve();
  assert.ok(!ready && submissions===1 && presented===0);
  complete();
  const film=await pending;
  assert.equal(film.frames,1260);
  await assert.rejects(film.frame(1),RangeError);
  await assert.rejects(film.frame(.5),RangeError);
  for(let i=0;i<film.frames;i++) {
    let done=false;
    const drawing=film.frame(i).then(()=>{done=true;});
    if(i===0) await assert.rejects(film.frame(1),/Wait/);
    await Promise.resolve();
    assert.ok(!done && submissions===i+2);
    complete();
    await drawing;
  }
  assert.equal(presented,film.frames);
  await assert.rejects(film.frame(frames-1),RangeError);
  await assert.rejects(film.frame(frames),RangeError);
});

test('a failed submission stops the take instead of skipping a frame',async()=>{
  let draws=0;
  const film=await capture(()=>draws++,{async onSubmittedWorkDone(){
    if(draws>1) throw new Error('device lost');
  }});
  await assert.rejects(film.frame(0),/device lost/);
  await assert.rejects(film.frame(0),/device lost/);
  assert.equal(draws,2);
});

test('title stays within seconds 2.5 to 5.5 and focus returns at the loop',()=>{
  assert.equal(fps,60);
  assert.equal(frames/fps,21);
  for(let i=0;i<frames;i++) {
    const a=nameOpacity(i), focus=focusWeight(i);
    assert.ok(a>=0 && a<=1 && focus>=0 && focus<=1);
    if(i<2.5*fps || i>=5.5*fps) assert.equal(a,0);
    if(i>=2.9*fps && i<=5.1*fps) assert.equal(a,1);
    assert.ok(Math.abs(focus-focusWeight((i+1)%frames))<.019);
  }
  assert.equal(focusWeight(0),1);
  assert.equal(focusWeight(frames/2),0);
});
