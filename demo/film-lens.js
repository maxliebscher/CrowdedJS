// Signed CoC and separate foreground coverage after Jimenez, Next Generation
// Post Processing (SIGGRAPH 2014), and Abadie, A Life of a Bokeh (SIGGRAPH
// 2018). Offline we can afford to visit every texel of the pupil. No sparse
// rings, bilinear depth samples, or temporal history at a moving silhouette.
const code=/* wgsl */`
@group(0) @binding(0) var image: texture_2d<f32>;
@group(0) @binding(1) var depth: texture_depth_2d;
@group(0) @binding(2) var<uniform> lens: vec4f;
@group(0) @binding(3) var<storage,read_write> exposure: array<vec4f>;
@group(0) @binding(4) var result: texture_storage_2d<rgba8unorm,write>;

// An 8 by 8 output tile and a 12 pixel border fit in 16 KiB.
var<workgroup> tile: array<vec4f,1024>;

fn circle(z: f32) -> f32 {
  let distance = 1.0 / mix(1.0 / 0.03, 1.0 / 400.0, z);
  // Keep the depth of the wing itself in the plane of acceptable focus.
  let delta = distance-lens.x;
  let error = max(abs(delta)-0.166, 0.0);
  return sign(delta)*min(12.0, select(lens.y,lens.z,delta<0.0)*error/distance);
}

fn gather(origin: i32) -> vec3f {
  let center = tile[origin];
  var front = vec4f(0.0);
  var back = vec4f(0.0);
  var hidden = vec4f(0.0);
  let radius = abs(center.a);
  // In the macro shots the entire back layer is soft; stop down for
  // the reveal. Only a nearer disc can spread over an in-focus texel.
  let limit = 12;
  for (var y = -limit; y <= limit; y++) {
    for (var x = -limit; x <= limit; x++) {
      let tap = tile[origin + 32*y + x];
      let r = abs(tap.a);
      let d = sqrt(f32(x*x+y*y));
      let rgba = vec4f(tap.rgb, 1.0);
      // Integrate the edge of each source disc over one texel. Normalize
      // by its own area so a distant speck contributes only its coverage.
      let disc = clamp(r+0.5-d,0.0,1.0)/max(1.0,3.14159265*r*r);
      if (tap.a < -0.5) {
        front += rgba*disc;
      } else if (center.a < -0.5) {
        // Reconstruct the missing background under a soft foreground edge
        // from uncovered neighbours, never from the foreground colour.
        hidden += rgba*max(0.0,radius+0.5-d);
      } else {
        // Intersect source and destination pupils. In particular a sharp
        // wing contributes nothing to the sky on the other side of its edge.
        let support = clamp(max(center.a,0.0)+0.5-d,0.0,1.0);
        back += rgba*disc*support;
      }
    }
  }
  let fg = front.rgb/max(front.a,0.00001);
  let base = back+hidden;
  var bg = center.rgb;
  if (base.a>0.0) { bg = base.rgb/base.a; }
  else if (front.a>0.0) { bg = fg; }
  return mix(bg,fg,min(front.a,1.0));
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id: vec3u,
        @builtin(local_invocation_index) lane: u32,
        @builtin(workgroup_id) group: vec3u) {
  let size = vec2i(textureDimensions(image));
  for (var i=lane; i<1024u; i+=64u) {
    let xy = vec2i(group.xy)*8 + vec2i(i32(i%32u),i32(i/32u))-12;
    let p = clamp(xy,vec2i(0),size-1);
    tile[i] = vec4f(textureLoad(image,p,0).rgb,circle(textureLoad(depth,p,0)));
  }
  workgroupBarrier();
  let color = gather(396+i32(lane/8u)*32+i32(lane%8u));
  let index = id.x+id.y*u32(size.x);
  var sum = color;
  if (lens.w!=0.0) { sum += exposure[index].rgb; }
  exposure[index] = vec4f(sum,1.0);
  if (lens.w>0.0) {
    let rgb = max(vec3f(0.0),sum*lens.w);
    let srgb = select(1.055*pow(rgb,vec3f(1.0/2.4))-0.055,12.92*rgb,rgb<=vec3f(0.0031308));
    textureStore(result,vec2i(id.xy),vec4f(srgb,1.0));
  }
}`;

export async function filmLens(renderer,target) {
  const {backend}=renderer, {device}=backend, {width,height}=target;
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const context=canvas.getContext('webgpu');
  const format='rgba8unorm';
  context.configure({device,format,usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
  const result=device.createTexture({size:[width,height],format,
    usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.COPY_SRC});
  const exposure=device.createBuffer({size:width*height*16,usage:GPUBufferUsage.STORAGE});
  const lens=device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',
    compute:{module:device.createShaderModule({code}),entryPoint:'main'}});
  let group;
  function expose(focus,weight,sample,samples) {
    // Three owns these two GPU textures. Bind only after the first scene draw.
    group??=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
      {binding:0,resource:backend.get(target.texture).texture.createView()},
      {binding:1,resource:backend.get(target.depthTexture).texture.createView()},
      {binding:2,resource:{buffer:lens}}, {binding:3,resource:{buffer:exposure}},
      {binding:4,resource:result.createView()},
    ]});
    const last=sample===samples-1;
    const aperture=.65+11.35*weight;
    device.queue.writeBuffer(lens,0,new Float32Array([focus,aperture,2.3+9.7*weight,last?1/samples:sample?-1:0]));
    const commands=device.createCommandEncoder();
    const pass=commands.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.dispatchWorkgroups(width/8,height/8);
    pass.end();
    if(last) commands.copyTextureToTexture({texture:result},{texture:context.getCurrentTexture()},[width,height]);
    device.queue.submit([commands.finish()]);
  }
  return {canvas,expose};
}
