import { BufferGeometry, Float32BufferAttribute, DataTexture, LinearFilter, LinearMipmapLinearFilter,
  SRGBColorSpace, DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import { Fn, positionWorld, cameraPosition, normalWorldGeometry, float, vec2, vec3, vec4,
  uv, texture, uniform, mix, dot, smoothstep, attribute } from 'three/tsl';
import { width, height, resolution, layerOffset, scaleFade, scales } from './scales.js';
import { fore, hind, segments } from './venation.js';

export const gap=4.8;
// The two membranes share the original hinge and one draw. Keep the coarse
// 8 x 5 lattice first (also used for the camera framing landmarks).
export function surface(layers) {
  const position=[],tex=[],layer=[],index=[],rib=[];
  function vertex(x,y,back,depth=0) {
    const u=x/256,z=.75-y/256;
    const rise=.027*Math.sin(Math.PI*u)-.015*z*z;
    const row=Math.round((y-(back?144:0))*resolution);
    const fold=layers[back][row*width+Math.min(width-1,Math.round(x*resolution))]??0;
    // Limit camber near the hinge so the raised hind sheet clears its
    // mate even at the last few degrees of the closed pose.
    const h=rise+(fold+gap*(back-.5))*Math.min(1,x/55)/256;
    position.push(.965*u,h+depth/256,z);
    rib.push(depth===0?0:1);
    tex.push(u,1-y/384);
    layer.push(back);
    return layer.length-1;
  }
  for(let j=0;j<=5;j++) for(let i=0;i<=8;i++) vertex(i*32,j*76.8,j>=4?1:0);
  for(const back of [0,1]) {
    const start=back?41:0,end=back?100:61,cols=64;
    const row=[];
    for(let j=start;j<=end;j++) {
      let previous;
      for(let i=0;i<=cols;i++) {
        const landmark=i%8===0 && j%20===0 && (!back || j>=80);
        const k=landmark?j/20*9+i/8:vertex(i*4,j*3.84,back);
        if(j>start && i>0) index.push(previous,row[i],row[i-1], row[i-1],row[i],k);
        previous=row[i];
        row[i]=k;
      }
    }
  }
  // Flattened octagonal tubes. The relief map carries the same section
  // beyond the core, into the surrounding scales at each junction. Rotate
  // a quarter facet so none of the UV triangles collapse on the tube sides.
  for(const [back,wing] of [fore,hind].entries()) for(const curve of wing.veins) {
    const steps=segments(wing,curve);
    let last;
    for(let j=0;j<=steps.length;j++) {
      const [a,b,r]=steps[Math.min(j,steps.length-1)];
      const [x,y]=j===steps.length?b:a;
      const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
      const start=layer.length;
      for(let i=0;i<8;i++) {
        const phi=(i+.25)*Math.PI/4,side=.6*r*Math.cos(phi);
        const k=vertex(x-side*Math.sin(angle),y+side*Math.cos(angle),back,.44*r*Math.sin(phi));
        if(j) {
          const next=(i+1)%8;
          index.push(last+i,last+next,k, k,last+next,start+next);
        }
      }
      last=start;
    }
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(position,3));
  geometry.setAttribute('uv',new Float32BufferAttribute(tex,2));
  geometry.setAttribute('hind',new Float32BufferAttribute(layer,1));
  geometry.setAttribute('rib',new Float32BufferAttribute(rib,1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function map(data) {
  const t=new DataTexture(data,width,height);
  t.minFilter=LinearMipmapLinearFilter;
  t.magFilter=LinearFilter;
  t.generateMipmaps=true;
  t.needsUpdate=true;
  return t;
}

export function membrane(sun,surfaceMaps=scales()) {
  const {pigment,relief,layers}=surfaceMaps;
  const color=map(pigment),bump=map(relief);
  color.colorSpace=SRGBColorSpace;
  const material=new MeshBasicNodeMaterial({side:DoubleSide,alphaTest:.46,alphaToCoverage:true});
  // Direct illumination is computed here, not by the crowd's flight tint.
  material.userData.membrane=true;
  const L=uniform(sun);
  material.colorNode=Fn(()=>{
    const back=attribute('hind','float');
    const p=vec2(uv().x.mul(256),uv().y.oneMinus().mul(384)).toVar();
    const size=vec2(256,480);
    const st=p.add(vec2(0,back.mul(layerOffset))).div(size);
    const dye=texture(color,st).toVar(),detail=texture(bump,st).toVar();
    // Unconditional gradients, in drawing units per pixel. Use the larger
    // footprint, including foreshortening. No derivatives after alpha test.
    const a=p.dFdx(),b=p.dFdy(),dx=positionWorld.dFdx(),dy=positionWorld.dFdy();
    const footprint=a.length().max(b.length());
    const visible=smoothstep(...scaleFade,footprint).oneMinus();
    const shingle=detail.a.sub(.5).mul(visible);
    const sign=a.x.mul(b.y).sub(b.x.mul(a.y)).sign();
    const U=dx.mul(b.y).sub(dy.mul(a.y)).normalize().mul(sign).toVar();
    const V=dy.mul(a.x).sub(dx.mul(b.x)).normalize().mul(sign).toVar();
    const view=cameraPosition.sub(positionWorld).normalize();
    const axis=normalWorldGeometry;
    const facing=axis.mul(dot(axis,view).sign());
    const slope=detail.rg.sub(128/255).mul(2.02).mul(attribute('rib','float').oneMinus())
      .add(vec2(shingle,shingle.mul(.54)));
    const N=facing.sub(U.mul(slope.x)).sub(V.mul(slope.y)).normalize();
    const incidence=dot(N,L).toVar();
    // Trace to the other sheet along the sun, in its rest coordinates. A
    // low-pass coverage tap gives a penumbra beside the overlapping edge.
    const direction=back.mul(-2).add(1);
    const toward=dot(axis,L).mul(direction);
    const travel=float(gap).mul(p.x.div(55).saturate()).div(toward.max(.135));
    const hit=p.add(vec2(dot(U,L),dot(V,L)).mul(travel));
    const other=hit.add(vec2(0,back.oneMinus().mul(layerOffset))).div(size);
    // Explicit LOD: hit already depends on first derivatives. Never take
    // implicit derivatives of that coordinate or of the projected normal.
    const penumbra=footprint.mul(resolution).max(1).log2().add(2);
    const shade=texture(color,other).level(penumbra).a.mul(smoothstep(0,.18,toward))
      .mul(mix(smoothstep(141,151,hit.y),smoothstep(229,240,hit.y).oneMinus(),back));
    const sunlit=shade.mul(.77).oneMinus();
    const orange=detail.b;
    const ambient=vec3(.58,.54,.54).add(facing.y.mul(.12));
    const direct=vec3(1.38,1.14,.92).mul(incidence.max(0)).mul(sunlit);
    // Stavenga, Giraldo & Hoenders (2006), Reflectance and transmittance
    // of light scattering scales stacked on the wings of pierid butterflies:
    // two equal diffuse layers, T12 = T²/(1-R²), including internal returns.
    // RGB coefficients here are artistic, not measured monarch spectra.
    const R=dye.rgb.mul(.31),T=dye.rgb.sqrt().mul(.72);
    const through=T.mul(T).div(R.mul(R).oneMinus()).mul(orange)
      .mul(incidence.negate().max(0)).mul(sunlit).mul(vec3(2.06,1.57,1.24));
    const rim=dot(view,N).abs().oneMinus().saturate().pow(3);
    // Suppress glints from unresolved facets (especially the lower rim).
    const spread=axis.dFdx().length().max(axis.dFdy().length());
    const glint=dot(view.add(L).normalize(),N).abs().pow(18).div(spread.mul(2).add(1));
    const velvet=rim.mul(.046).add(glint.mul(.052)).add(shingle.mul(.024))
      .mul(sunlit).mul(orange.mul(.62).oneMinus());
    const rgb=dye.rgb.mul(ambient.add(direct)).add(through).add(vec3(1,.84,.72).mul(velvet));
    return vec4(rgb.max(0),dye.a);
  })();
  return {geometry:surface(layers),material};
}
