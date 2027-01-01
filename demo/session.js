// Opt-in local checks. The visitor interface never displays diagnostics.
import { sizes } from './tour.js';

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export async function measure(tour,controls,tap) {
  controls.select(0);
  const results=[];
  for(const n of sizes) {
    tour.setCount(n);
    controls.update();
    tap(.51,.48);
    await wait(600);
    tap(.5,.46,true);
    const samples=[];
    let last=performance.now();
    const start=last;
    while(last-start<3000) {
      await new Promise(requestAnimationFrame);
      const now=performance.now();
      samples.push(now-last);
      last=now;
    }
    samples.sort((a,b)=>a-b);
    await wait(1600);
    const settled=window.measureCrowd();
    results.push({requested:n,visible:settled.visible,
      medianMs:samples[Math.floor(samples.length*.5)],
      p95Ms:samples[Math.floor(samples.length*.95)]});
  }
  const canvas=document.getElementById('flight');
  console.log({
    renderer:window.measureCrowd().backend,
    browser:navigator.userAgent,width:canvas.width,height:canvas.height,
    readyMs:performance.getEntriesByName('crowd-ready')[0].startTime,results,
  });
}

export function capture(select) {
  const wings=document.getElementById('flight');
  const output=document.createElement('canvas');
  output.width=wings.width;
  output.height=wings.height;
  const context=output.getContext('2d');
  const stream=output.captureStream();
  const recorder=new MediaRecorder(stream,{mimeType:'video/webm',videoBitsPerSecond:16000000});
  const chunks=[];
  recorder.ondataavailable=e=>chunks.push(e.data);
  recorder.onstop=()=>{
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob(chunks,{type:'video/webm'}));
    link.download='monarch-valley.webm';
    link.click();
    stream.getTracks().forEach(track=>track.stop());
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  let start,finished=false;
  return ()=>{
    if(finished) return;
    if(start===undefined) {
      recorder.start();
      start=performance.now();
      [2700,6600,9300,12000].forEach((at,index)=>setTimeout(()=>select(index+1),at));
    }
    context.drawImage(wings,0,0);
    if(performance.now()-start>=15000) {
      finished=true;
      requestAnimationFrame(()=>recorder.stop());
    }
  };
}
