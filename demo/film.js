import * as T from 'three/webgpu';
import { filmLens } from './film-lens.js';
import { valleyCamera } from './camera.js';
import { count, createTake, filmCamera, focusWeight, frames, nameOpacity } from './film-track.js';
import { prepareValley } from './stage.js';

// Only publish the controls after a complete off-screen draw. The first call
// presents the same initial state. Never run two steps on one pending frame.
export async function capture(draw,queue) {
  draw(0,false);
  await queue.onSubmittedWorkDone();
  let next=0, busy=false, failed;
  return Object.freeze({
    frames,
    async frame(i) {
      if(failed) throw failed;
      if(busy) throw new Error('Wait for the current frame to finish');
      if(!Number.isInteger(i) || i!==next || i>=frames) {
        throw new RangeError('Expected the next frame in order, starting at zero');
      }
      busy=true;
      try {
        draw(i,true);
        await queue.onSubmittedWorkDone();
        next++;
      } catch(error) {
        failed=error;
        throw error;
      } finally {
        busy=false;
      }
    },
  });
}

export async function prepareFilm(canvas) {
  if(!navigator.gpu) throw new Error('Film capture requires WebGPU');
  const width=1920, height=1080;
  canvas.width=width;
  canvas.height=height;
  const output=canvas.getContext('2d',{alpha:false});
  const font='32px Georgia, serif';
  const type=document.fonts.load(font,'CrowdedJS');
  const renderer=new T.WebGPURenderer({antialias:false,alpha:false});
  renderer.setPixelRatio(1);
  renderer.setSize(width,height,false);
  const camera=valleyCamera(width/height);
  const take=createTake();
  const {scene,update}=await prepareValley(renderer,take,true);
  const {isWebGPUBackend,device}=renderer.backend;
  if(!isWebGPUBackend || !device?.queue) throw new Error('Film capture requires WebGPU');
  let lost;
  renderer.onDeviceLost=()=>{lost=new Error('WebGPU device lost during capture');};

  // Resolve neither colour nor depth across the outline before the lens.
  // Each shutter sample owns both at exactly the same subpixel position.
  const target=new T.RenderTarget(width,height,{
    type:T.HalfFloatType,depthTexture:new T.DepthTexture(width,height,T.FloatType),
  });
  renderer.setRenderTarget(target);
  const point=new T.Vector3();
  filmCamera(camera,0);
  update(camera,count);
  const [lens]=await Promise.all([filmLens(renderer,target),type,renderer.compileAsync(scene,camera)]);
  const samples=16;
  return capture((i,present)=>{
    if(lost) throw lost;
    for(let s=0;s<samples;s++) {
      // Stratify the 180 degree shutter and both pixel axes. Repeat the
      // same rotated pattern each frame, including across the loop seam.
      const offset=k=>((s*k)%samples+.5)/samples-.5;
      const frame=(i+offset(1)*.5+frames)%frames;
      take.sample(frame);
      filmCamera(camera,frame);
      camera.setViewOffset(width,height,offset(5),offset(7),width,height);
      update(camera,count,undefined,s===0);
      renderer.render(scene,camera);
      const focus=-point.copy(take.flies[3]).applyMatrix4(camera.matrixWorldInverse).z;
      lens.expose(focus,focusWeight(frame),s,samples);
    }
    if(!present) return;
    // Keep a readable frame after the WebGPU swap chain presents its texture.
    // Copy in this task, before yielding to the queue fence.
    output.drawImage(lens.canvas,0,0);
    const alpha=nameOpacity(i);
    if(alpha>0) {
      output.save();
      output.globalAlpha=alpha;
      output.font=font;
      output.fillStyle='#fff2d6';
      output.shadowColor='#160f08';
      output.shadowBlur=6;
      output.shadowOffsetY=1;
      output.fillText('CrowdedJS',60,1029);
      output.restore();
    }
  },device.queue);
}
