import * as T from 'three';
import { membrane as feedingWings } from './membrane.js';
import { addBody } from './monarch-body.js';
import { bakeModel, createRandom } from 'crowdedjs';
import { scales } from './scales.js';
import { swarmWing, wingAtlas } from './swarm-wing.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Sparse swept guard hairs keep a soft silhouette up to the macro range.
// Most of the coat is subpixel here, so keep the closed shell beneath it.
function flightCoat() {
  const rand=createRandom(344),pos=[],rgb=[];
  for(let i=0;i<220;i++) {
    const [z,r,len]=i<165?[.104,.068,.134]:[-.17,.04,.26];
    const a=rand()*Math.PI*2,u=Math.cos(a),v=Math.sin(a),t=.9*rand.signed();
    const base=r*Math.sqrt(1-t*t)-.004,h=rand.range(.011,.023),w=.003;
    const x=u*base,y=v*base,b=z+t*len;
    pos.push(x-w*v,y+w*u,b,x+w*v,y-w*u,b,x+u*h,y+v*h,b-h*.88);
    rgb.push(.024,.014,.012,.024,.014,.012,.13,.074,.056);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(pos.length/3*2),2));
  g.setIndex(Array.from({length:pos.length/3},(_,i)=>i));
  g.computeVertexNormals();
  return g;
}

// Keep the trunk solid even in silhouette. Small cream markings on the
// middle mesh continue the line of hair tufts across the detail switch.
function flightBody(body,close) {
  if(!close) {
    const shell=new T.OctahedronGeometry(1).scale(.071,.067,.37).translate(0,0,-.052);
    const mesh=new T.Mesh(shell,new T.MeshBasicMaterial({color:0x20171b}));
    mesh.name='body';
    body.add(mesh);
    return;
  }
  addBody(body,false);
  const mesh=body.children[0],parts=[mesh.geometry,flightCoat()];
  for(const side of [-1,1]) {
    for(const [x,y,z,r] of [[.056,.016,.17,.014],[.061,-.024,.144,.012],
      [.066,-.006,.105,.009],[.057,-.029,.07,.012],[.045,.024,.26,.009],
      [.034,-.012,-.063,.009],[.038,-.012,-.127,.009],[.038,-.012,-.19,.009],
      [.034,-.012,-.25,.009],[.029,-.012,-.31,.009]]) {
      const spot=new T.OctahedronGeometry(1).scale(r,r,r*1.5).translate(side*x,y,z);
      const count=spot.attributes.position.count;
      spot.setIndex(Array.from({length:count},(_,i)=>i));
      spot.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(count*3).fill(.81),3));
      parts.push(spot);
    }
  }
  mesh.geometry=mergeGeometries(parts);
}

export function monarch(texture,sun=new T.Vector3(.118,.145,-.982).normalize()) {
  const maps=scales();
  const hero=feedingWings(sun,maps);
  const membrane=swarmWing(texture??wingAtlas(maps),sun);
  function model(close,detailed=false) {
    const root = new T.Group(), body = new T.Group();
    root.add(body);
    body.name = 'thorax';
    body.rotation.order='ZXY';
    body.rotation.x=-.24;
    const landing=detailed ? addBody(body,true) : [];
    if(!detailed) flightBody(body,close);
    const geometry = detailed?hero.geometry:new T.PlaneGeometry(.965,1.5,close?8:1,close?5:1)
      .rotateX(Math.PI/2).translate(.965/2,0,0);
    if(close && !detailed) {
      const pos=geometry.attributes.position;
      // The first span of the curved wing must stay outside its hinge,
      // including when both wings stand almost upright on a flower.
      for(let i=0;i<pos.count;i++) pos.setY(i,.027*Math.sin(Math.PI*pos.getX(i)/.965)-.015*pos.getZ(i)**2);
      geometry.computeVertexNormals();
    }
    const tracks=[];
    for (const side of [-1,1]) {
      const wing=new T.Mesh(geometry,detailed?hero.material:membrane);
      wing.name=side===1?'starboard':'port';
      wing.position.set(.028*side,.018,0);
      wing.scale.x=side;
      body.add(wing);
      tracks.push(new T.NumberKeyframeTrack(wing.name+'.rotation[z]',
        [0,.08,.14,.23,.31,.38,.45],[.26,.98,1.22,.42,-.36,-.17,.26].map(v=>side*v)));
    }
    const clips=[-.57,.57].map(bank=>new T.AnimationClip(bank<0?'left':'right',.45,[
      ...tracks,new T.NumberKeyframeTrack('thorax.rotation[z]',[0,.45],[bank,bank]),
    ]));
    if(detailed) clips.push(new T.AnimationClip('settle',1.2,[
      ...landing,
      new T.NumberKeyframeTrack('thorax.rotation[x]',[0,1.2],[0,0]),
      ...['port','starboard'].map((name,i)=>new T.NumberKeyframeTrack(
        name+'.rotation[z]',[0,.5,1,1.2],[.44,1,1.475,1.475].map(a=>i?a:-a))),
    ]));
    return bakeModel(root,clips,{lods:false});
  }
  return {feeding:model(true,true),close:model(true),distant:model(false)};
}
