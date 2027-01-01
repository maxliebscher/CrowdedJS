import { DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, NoBlending,
  SRGBColorSpace, MeshBasicNodeMaterial } from 'three/webgpu';
import { Fn, attribute, cameraPosition, dot, mix, normalWorldGeometry, positionWorld,
  smoothstep, step, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { width, resolution, layerOffset } from './scales.js';

export const tileWidth=256,tileHeight=384;
const atlasWidth=2*tileWidth;
const linear=Float32Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
const encode=v=>Math.round(255*(v<.0031308?12.92*v:1.055*v**(1/2.4)-.055));

// Columns: viewed from the fore and hind sheet respectively. Rows: fresh
// and worn. Resolve the actual two sheets in linear light, not independently
// drawn copies of their contours. A nick removes coverage, not opacity.
export function wingAtlas({pigment}) {
  const pixels=new Uint8Array(atlasWidth*tileHeight*2*4);
  const n=resolution**2;
  for(let side=0;side<2;side++) for(let y=0;y<tileHeight;y++) for(let x=0;x<tileWidth;x++) {
    let r=0,g=0,b=0,a=0;
    for(let j=0;j<resolution;j++) for(let i=0;i<resolution;i++) {
      const k=4*((y*resolution+j)*width+x*resolution+i);
      const f=y<240?k:-1,h=y>=144?k+4*layerOffset*resolution*width:-1;
      const top=side?h:f,under=side?f:h;
      const front=top<0?0:pigment[top+3]/255;
      const back=under<0?0:(1-front)*pigment[under+3]/255;
      if(front) {
        r+=front*linear[pigment[top]];g+=front*linear[pigment[top+1]];b+=front*linear[pigment[top+2]];
      }
      if(back) {
        r+=back*linear[pigment[under]];g+=back*linear[pigment[under+1]];b+=back*linear[pigment[under+2]];
      }
      a+=front+back;
    }
    if(!a) continue;
    const dest=4*(y*atlasWidth+side*tileWidth+x);
    pixels[dest]=encode(r/a);
    pixels[dest+1]=encode(g/a);
    pixels[dest+2]=encode(b/a);
    pixels[dest+3]=Math.round(255*a/n);
  }
  const row=pixels.length/2;
  pixels.copyWithin(row,0,row);
  for(const [x,y,r] of [[244,66,6],[244,74,3],[220,155,4],[190,287,7],[181,302,3],[109,352,5]]) {
    for(let j=-r;j<=r;j++) for(let i=-r;i<=r;i++) {
      if(i*i+j*j>r*r+2*r*Math.sin(i*13+j*7)) continue;
      for(const side of [0,1]) pixels[row+4*((y+j)*atlasWidth+side*tileWidth+x+i)+3]=0;
    }
  }
  const atlas=new DataTexture(pixels,atlasWidth,2*tileHeight);
  atlas.colorSpace=SRGBColorSpace;
  atlas.minFilter=LinearMipmapLinearFilter;
  atlas.magFilter=LinearFilter;
  atlas.anisotropy=4;
  atlas.generateMipmaps=true;
  atlas.needsUpdate=true;
  return atlas;
}

// Same diffuse response as membrane.js without resolving individual scales.
// A single filtered fetch; red/blue contrast separates orange from cream and
// soot. The blue instance channel selects wear, green sets pigment warmth.
export function swarmWing(atlas,sun) {
  const material=new MeshBasicNodeMaterial({side:DoubleSide,alphaTest:.45,blending:NoBlending});
  const L=uniform(sun);
  material.colorNode=Fn(()=>{
    const traits=attribute('crowdTint','vec4');
    const axis=normalWorldGeometry.negate();
    const view=cameraPosition.sub(positionWorld).normalize();
    const facing=dot(axis,view);
    const N=axis.mul(facing.sign());
    const incidence=dot(N,L);
    const st=vec2(uv().x,uv().y.oneMinus()).mul(.5);
    const offset=vec2(step(0,facing),traits.b).mul(.5);
    // Differentiate only local UVs, never the discontinuous page index.
    const ink=texture(atlas,st.add(offset)).grad(st.dFdx(),st.dFdy()).toVar();
    const orange=smoothstep(.16,.52,ink.r.sub(ink.b));
    const dye=ink.rgb.mul(mix(vec3(1),vec3(1,traits.g,1),orange));
    const ambient=vec3(.58,.54,.54).add(N.y.mul(.12));
    const direct=vec3(1.38,1.14,.92).mul(incidence.max(0));
    const R=dye.mul(.31);
    const through=dye.mul(.72*.72).div(R.mul(R).oneMinus()).mul(orange)
      .mul(incidence.negate().max(0)).mul(vec3(2.06,1.57,1.24));
    // The mip's fractional coverage is only a cutout decision. Surviving
    // fragments always write alpha one and the depth of this wing.
    return vec4(dye.mul(ambient.add(direct)).add(through),step(.45,ink.a));
  })();
  return material;
}
