import { PlaneGeometry } from 'three';

// The panorama subtends four units horizontally per unit of viewing depth.
// Keep its sun and skyline fixed. Below the trees, extend the lower slopes
// into the valley instead of exposing the unused, pale part of the bake.
export function panoramaGeometry() {
  const geometry=new PlaneGeometry(800,400,128,64).translate(0,1.42-100,-195);
  const {position,uv}=geometry.attributes;
  for(let i=0;i<position.count;i++) {
    const x=Math.abs(position.getX(i))/200;
    const y=(position.getY(i)-1.42)/200;
    const s=Math.max(0,Math.min(1,(x-.42)/.34));
    const foot=-.09+.14*s*s*(3-2*s);
    const v=y<foot+.1 ? foot+.1*Math.exp((y-foot-.1)*10) : y;
    uv.setY(i,.5+v);
  }
  return geometry;
}

// The diagonal landing view reaches well beyond the ordinary meadow floor.
export const meadowEdge=z=>Math.max(22,(6.4-z)*2);
