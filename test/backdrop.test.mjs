import { filmCamera, frames } from '../demo/film-track.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { panoramaGeometry, meadowEdge } from '../demo/backdrop.js';
import { frameView, valleyCamera } from '../demo/camera.js';
import { views, createTour } from '../demo/tour.js';

// Cast along all four sides, including the corners. The actual triangle UVs
// matter here. A hit on the pale border below the mountains is still a hole.
const sky=panoramaGeometry();
sky.computeBoundingBox();
const {min:lo,max:hi}=sky.boundingBox;
const {widthSegments:cols,heightSegments:rows}=sky.parameters;
const uv=sky.attributes.uv;
function imageHeight(x,y) {
  const u=(x-lo.x)/(hi.x-lo.x)*cols, v=(hi.y-y)/(hi.y-lo.y)*rows;
  const i=Math.min(cols-1,Math.floor(u)), j=Math.min(rows-1,Math.floor(v));
  const a=j*(cols+1)+i, b=a+cols+1;
  const s=u-i, t=v-j;
  return s+t<=1 ? uv.getY(a)*(1-s-t)+uv.getY(a+1)*s+uv.getY(b)*t
    : uv.getY(b+1)*(s+t-1)+uv.getY(a+1)*(1-t)+uv.getY(b)*(1-s);
}

function checkEdges(camera,label) {
  camera.updateMatrixWorld();
  const p=camera.position,m=camera.matrixWorld.elements;
  const rx=1/camera.projectionMatrix.elements[0], ry=1/camera.projectionMatrix.elements[5];
  function ray(s,t) {
    const dx=m[0]*rx*s+m[4]*ry*t-m[8];
    const dy=m[1]*rx*s+m[5]*ry*t-m[9];
    const dz=m[2]*rx*s+m[6]*ry*t-m[10];
    const distance=(lo.z-p.z)/dz;
    const x=p.x+distance*dx, y=p.y+distance*dy;
    if(distance<camera.near || distance>camera.far || x<lo.x || x>hi.x || y<lo.y || y>hi.y) {
      assert.fail(`${label}: sky miss on ray ${s},${t}`);
    }
    const height=imageHeight(x,y);
    // Safe lower bounds of the checked-in panorama, including the side ridges.
    const bottom=Math.abs(x)>=160 ? .535 : Math.abs(x)>=140 ? .48 : .397;
    if(!(height>=bottom && height<1)) assert.fail(`${label}: exposed lower or upper image edge`);
    const atField=p.x+dx*(-15-p.z)/dz;
    if(Math.abs(atField)>meadowEdge(-15)) assert.fail(`${label}: bare side of the meadow`);
  }
  for(let i=0;i<32;i++) {
    const u=i/16-1;
    ray(u,-1); ray(1,u); ray(-u,1); ray(-1,-u);
  }
}

test('mountains and grass fill every edge throughout all five views, portrait to ultrawide',()=>{
  // Include lens breakpoints and the wider canvas left by a bottom bar.
  const aspects=[.39,9/19,9/16,2/3,3/4,1,4/3,3/2,16/9,2,21/9,2.7,3.8];
  for(const [angle,limit] of [[49,1.1],[36,.80],[37,.99],[37,.98],[19,.66]]) {
    aspects.push(limit/Math.tan(angle*Math.PI/360));
  }
  const cameras=aspects.map(valleyCamera);
  const tour=createTour(1);
  tour.select(1);
  for (const view of views) {
    // A manual selection can outlast the tour. Include a complete orbit
    // and two passes through the landing at different camera bearings.
    const duration=Math.max(view.duration,view.id==='landing'?34:21);
    for(let i=0;i<=Math.ceil(60*duration);i++) {
      if(view.id==='landing' && i) tour.advance(1/60);
      for(const camera of cameras) {
        frameView(camera,view.id,i/60,tour.flock.flies[0]);
        checkEdges(camera,`${view.id}, frame ${i}, aspect ${camera.aspect}`);
      }
    }
  }
});

test('the entire film stays inside the panorama and the grassy field',()=>{
  const camera=valleyCamera(16/9);
  for(let i=0;i<frames;i++) {
    filmCamera(camera,i);
    checkEdges(camera,'film frame '+i);
  }
});
