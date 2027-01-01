import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { basename } from 'node:path';

const dir = 'out/CrowdedJS';
const three = 'node_modules/three';
await mkdir(dir, { recursive: true });
await cp('demo', dir, { recursive: true });
await cp('docs/monarch.webp', dir+'/monarch.webp');
await cp('promo', dir+'/promo', { recursive: true });
await cp('LICENSE', dir+'/license.txt');
await cp('NOTICE', dir+'/notice.txt');
await cp('src', dir+'/src', { recursive: true, filter: path => basename(path) !== 'people' });

// r188 split WebGPU and TSL's shared nodes into a separate browser module.
const files = await readdir(three+'/build');
const modules = ['three.core.js', 'three.webgpu.js', 'three.tsl.js'];
// The WebGL 2 fallback now ships inside the WebGPU build.
await rm(dir+'/three.module.js', { force: true });
if (files.includes('three.nodes.js')) modules.push('three.nodes.js');
else await rm(dir+'/three.nodes.js', { force: true });
for (const file of modules) await cp(three+'/build/'+file, dir+'/'+file);

await cp(three+'/LICENSE', dir+'/three-license.txt');
await cp(three+'/examples/jsm/utils/BufferGeometryUtils.js', dir+'/merge.js');
for(const file of ['DepthOfFieldNode.js','GaussianBlurNode.js']) {
  await cp(three+'/examples/jsm/tsl/display/'+file,dir+'/'+file);
}

const { bakeMeadow } = await import('./bake/meadow.mjs');
await bakeMeadow(dir);
for (const name of ['weedsjs','groundsjs','allweatherjs']) {
  await cp('node_modules/'+name+'/LICENSE',dir+'/'+name+'-license.txt');
}
await cp('node_modules/groundsjs/NOTICE',dir+'/groundsjs-notice.txt');
