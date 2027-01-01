import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createCrowd, hash } from 'crowdedjs';
import { nodeMaterials } from 'crowdedjs/nodes';
import { monarch } from './wing.js';
import { nearCount, flowers } from './flight.js';
import { valley } from './valley.js';

// Combine the two rigid parts *after* baking: their crowdIndex attributes
// still address different bones, but both can be submitted in one draw.
function pairWings(model) {
  const {parts}=model.levels[0];
  const right=parts.pop(),left=parts.at(-1);
  left.geometry=mergeGeometries([left.geometry,right.geometry]);
}

export const nearDistance=1.9;

// The baked bounding sphere includes the empty corners of the membrane.
// Reject promotions wholly beyond a viewport corner using the swept radius
// (also checked through the fold in flight.test). Work at the centre depth,
// inflating the radius by the slope of the extreme camera ray.
function nearCamera(camera,point,scale) {
  if(point.lengthSq()>nearDistance**2) return false;
  const m=camera.projectionMatrix.elements;
  const x=Math.max(0,Math.abs(point.x+point.z*m[8]/m[0])+point.z/m[0]);
  const y=Math.max(0,Math.abs(point.y+point.z*m[9]/m[5])+point.z/m[5]);
  return x*x+y*y<(1.26*scale)**2*(1+1/m[0]**2+1/m[5]**2);
}

// Only the inner flight can come close to the camera. Reserve an alternate
// slot for each of those tracks, sharing the exact same motion and ID. Slots
// are mutually exclusive, including for all samples of a film exposure.
export function flightCrowd(flock,film,sun) {
  const models=monarch(undefined,sun);
  pairWings(models.close);
  pairWings(models.distant);
  const n=flock.figures.length, inner=Math.min(n,nearCount);
  const figures=flock.figures.map((figure,i)=>i<inner?{...figure,model:'close'}:figure);
  for(let id=0;id<inner;id++) {
    const {motion}=flock.figures[id],track={id};
    figures.push({model:'feeding',motion:{...motion,sample:(t,out)=>motion.sample(t,out,track)}});
  }
  const crowd=createCrowd({
    models,figures,minSize:0,materials:nodeMaterials(),
    tint:(material,mesh,model)=>model==='feeding' && !material.isNodeMaterial?1:0,
  });
  crowd.object.traverse(child=>{child.castShadow=child.receiveShadow=false;});
  const sizes=new Float32Array(n),warmth=new Float32Array(inner);
  for(let i=0;i<n;i++) {
    // Vary the drawn size, not the flight solver's spacing, beat or trajectory.
    sizes[i]=i<flowers.length ? 1 : .92+.16*hash(451,i);
    const f=crowd.figures[i];
    f.r=1;
    f.g=.86+.28*hash(75,i);
    f.b=hash(985,i)<.12?1:0;
    if(i<inner) warmth[i]=f.g-1;
  }
  const noCasters=[],point=new T.Vector3();
  const full=new Array(inner);
  let previousCount=n;
  function update(camera,active,scale,select=true) {
    camera.updateMatrixWorld();
    for(let i=active;i<previousCount;i++) crowd.figures[i].visible=false;
    previousCount=active;
    for(let i=0;i<active;i++) {
      const b=flock.flies[i],f=crowd.figures[i],size=scale?.[i]??1;
      f.visible=size>0;
      f.scale=b.size*size*sizes[i];
      if(i>=inner) continue;
      const near=crowd.figures[n+i];
      if(select) {
        point.copy(b).applyMatrix4(camera.matrixWorldInverse);
        full[i]=(film?i===3:i<flowers.length) || nearCamera(camera,point,f.scale);
        // Match the macro pigment before the hard switch. No opacity fade.
        f.g=1+warmth[i]*T.MathUtils.smoothstep(point.length(),nearDistance,nearDistance+.6);
      }
      near.visible=full[i] && f.visible;
      f.visible=f.visible && !full[i];
      near.scale=f.scale;
      if(!near.visible) continue;
      // Original illumination of the feeding model, including the lead.
      const light=Math.abs(Math.sin(b.heading)*Math.sin(2*Math.PI*b.clock/.45+(b.bank-.5)*1.14))*.72;
      const flash=b.flash*(film?.36:1);
      near.r=1+light+flash*1.35;
      near.g=1+light*.8+flash*1.65;
      near.b=1+flash;
    }
    for(let i=active;i<inner;i++) crowd.figures[n+i].visible=false;
    crowd.setTime(flock.time,camera,noCasters);
  }
  return {crowd,update};
}

// The tour and the offline take share all geometry, lighting and poses.
export async function prepareValley(renderer,flock,film=false) {
  const scene=new T.Scene();
  const sun=new T.Vector3();
  const meadow=valley(scene,renderer,film,sun);
  const flight=flightCrowd(flock,film,sun);
  const {crowd}=flight;
  scene.add(crowd.object);
  const [updateMeadow]=await Promise.all([meadow,renderer.init()]);
  function update(camera,active,scale,select) {
    updateMeadow(flock.flies,active);
    flight.update(camera,active,scale,select);
  }
  return {scene,update,crowd};
}
