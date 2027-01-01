import * as T from 'three';
import { prepareValley } from './stage.js';
import { createTour, views } from './tour.js';
import { lookAround, valleyCamera } from './camera.js';
import { connectControls } from './controls.js';

const canvas=document.getElementById('flight');
const task=new URLSearchParams(location.search);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const camera=valleyCamera(canvas.clientWidth/Math.max(1,canvas.clientHeight));
const tour=createTour(camera.aspect,reduced.matches);
const {flock}=tour;
const look=lookAround(), ahead=new T.Vector3();
let ready=false, inView=true, dirty=true, last=0, request=0, renders=0, captureLayer;

// The WebGPU renderer selects its WebGL 2 backend on devices without WebGPU.
const renderer=new T.WebGPURenderer({canvas,antialias:true,forceWebGL:task.has('fallback')});
renderer.onDeviceLost=()=>{
  if(renderer.backend.isWebGPUBackend && !task.has('fallback')) {
    task.set('fallback','');
    location.replace('?'+task);
  }
};
const {scene,update,crowd}=await prepareValley(renderer,flock);
const controls=connectControls(tour,requestDraw,tap,look);
// ?view=wave opens that view and stays on it.
const wanted=views.findIndex(view=>view.id===task.get('view'));
if(wanted>=0) controls.select(wanted);

function draw(dt) {
  const index=tour.index;
  tour.advance(dt);
  if(tour.index!==index) controls.update();
  controls.advance();
  tour.camera(camera);
  look.update(dt);
  // The landing circles its butterfly, every other view the middle of the meadow.
  const at=tour.index===1 ? flock.flies[0] : ahead.set(0,1.4,0);
  look.apply(camera,camera.position.distanceTo(at));
  update(camera,tour.active,tour.scale);
  renderer.render(scene,camera);
  captureLayer?.();
  renders++;
}

// Input always gets the next frame. Stop entirely for still or hidden views.
function sync() {
  const still=reduced.matches && !look.moving || controls.paused;
  if(!ready || document.hidden || !inView || (still && !dirty)) {
    cancelAnimationFrame(request);
    request=last=0;
  } else if(!request) request=requestAnimationFrame(tick);
}
function tick(now) {
  request=0;
  const delta=last ? now-last : 0;
  if(dirty || !last || delta>=1000/60-.5) {
    draw(dirty || controls.paused ? 0 : Math.min(.1,delta/1000));
    dirty=false;
    last=now;
  }
  sync();
}
// A fresh frame without time passing. Pause only needs the loop to start or stop.
function requestDraw(fresh=true) {
  if(fresh) dirty=true;
  sync();
}
function resize() {
  const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
  const ratio=Math.min(devicePixelRatio,1.5);
  const width=Math.round(w*ratio), height=Math.round(h*ratio);
  if(ready && canvas.width===width && canvas.height===height && camera.aspect===w/h) return;
  renderer.setSize(width,height,false);
  camera.aspect=w/h;
  camera.updateProjectionMatrix();
  tour.resize(camera.aspect);
  requestDraw();
}
function tap(x,y,scare=false) {
  const ray=new T.Raycaster(), point=new T.Vector3();
  ray.setFromCamera(new T.Vector2(x*2-1,1-y*2),camera);
  if(ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,0,1),-1.6),point)) {
    tour.signal(point.x,point.y,scare);
    controls.update();
    requestDraw();
  }
}

resize();
draw(0);
document.getElementById('still').remove();
dirty=false;
ready=true;
new ResizeObserver(resize).observe(canvas);
new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;sync();}).observe(canvas);
document.addEventListener('visibilitychange',sync);
reduced.addEventListener('change',()=>{
  tour.setReduced(reduced.matches);
  if(reduced.matches) controls.takeOver();
  requestDraw();
});
sync();

window.measureCrowd=()=>({
  renders, count:tour.count, visible:crowd.stats.visible, pending:!!request, time:flock.time,
  backend:renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2',
});
performance.mark('crowd-ready');
if(['localhost','127.0.0.1'].includes(location.hostname) && !reduced.matches && (task.has('measure') || task.has('capture'))) {
  const session=await import('./session.js');
  controls.takeOver();
  if(task.has('measure')) session.measure(tour,controls,tap);
  else captureLayer=session.capture(controls.select);
}
