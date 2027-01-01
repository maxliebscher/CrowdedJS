// Fixed sun and distant scenery. Bake once for both backends.
import * as T from 'three';
import { createWeather, createWeatherSky, airProfile, transmission } from 'allweatherjs';
import { createGrounds, createSurfaces } from 'groundsjs';
import { growNeedleTree, createNeedleTexture } from 'weedsjs/conifers';
import { createRandom, noise2 } from '../../src/random.js';

const renderer = new T.WebGLRenderer({alpha:true,antialias:true, preserveDrawingBuffer:true});
renderer.setSize(3072, 768);
renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.05;
const scene=new T.Scene();
const camera=new T.PerspectiveCamera(2*Math.atan(.5)*180/Math.PI,4,1,18000);
const weather=createWeather({preset:{clouds:.215,fog:.22},north:85,hour:18.06,seed:57});
const state=weather.update(0,camera.position);
const sun=new T.Vector3().copy(state.sun);
const atmosphere=new T.Scene();
const sky=await createWeatherSky({renderer,camera,scene:atmosphere,quality:'high'});
const air=airProfile(state);
const rand=createRandom(45);
const {abs,min,max,sin,cos}=Math;

// The gallery view looks down a valley, with the pass set just below the sun.
function height(x,z) {
  const d=-z;
  const u=x/d-.13-.17*sin(Math.log(d)*3.2);
  const a=Math.log(d)*2.6;
  let v=-.048+.036*Math.log(d/220)+min(.17,abs(u)*.18);
  v+=.043*cos(a*3+u*2.7)+.043*sin(7*u+a);
  for(let f=4; f<1024; f*=2) {
    v+=(.43-abs(noise2(f,u*f+a,a*.37*f)))*.32/f**.84;
  }
  return d*(v-.073-.065*Math.exp(-((u*u)*16)));
}
const terrain=createGrounds({height});
const along=300, across=950;
const range=new T.PlaneGeometry(1,1,across,along);
const pos=range.attributes.position;
for(let i=0;i<pos.count;i++){
  const d=130*Math.pow(82,1-Math.floor(i/(across+1))/along);
  const x=pos.getX(i)*d*4.2;
  pos.setXYZ(i,x,terrain.at(x,-d),-d);
}
range.computeVertexNormals();
const rock=new T.Color(0x726066), forest=new T.Color(0x142935);
const haze=new T.Color(0xffad6b), blue=new T.Color(0x99959d);
const n=new T.Vector3(), p=new T.Vector3();
const colors=[];
function veil(x,y,z){
  const dist=Math.hypot(x,y,z);
  const facing=max(0,(x*sun.x+y*sun.y+z*sun.z)/dist);
  return blue.clone().lerp(haze,facing**8)
    .multiplyScalar(.8+1.6*facing**48);
}
for(let i=0;i<pos.count;i++){
  p.fromBufferAttribute(pos,i);
  n.fromBufferAttribute(range.attributes.normal,i);
  const {x,y,z}=p;
  const light=max(0,n.dot(sun));
  const stone=min(1,max(0,(y-165)/460+(1-n.y)*.65));
  const c=forest.clone().lerp(rock,stone).multiplyScalar(.45+.44*n.y);
  c.r+=light*.052; c.g+=light*.035; c.b+=light*.023;
  c.lerp(veil(x,y,z),1-.91*transmission(air,p.length(),0,y)**1.35);
  colors.push(c.r,c.g,c.b);
}
range.setAttribute('color',new T.Float32BufferAttribute(colors,3));
scene.add(new T.Mesh(range,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})));
for(let k=0;k<4;k++){
  const species=['fir','pine','larch','spruce'][k];
  const tree=growNeedleTree(species,{seed:k+3,height:15,detail:'low'});
  // Preserve the needle coverage, with aerial perspective applied to the
  // whole silhouette instead of tinting distant haze with the needle map.
  const needles=createNeedleTexture(species);
  for(const {data} of needles.mipmaps) {
    for(let i=0;i<data.length;i+=4) data[i]=data[i+1]=data[i+2]=255;
  }
  const trees=new T.InstancedMesh(tree.leaves,new T.MeshBasicMaterial({side:T.DoubleSide,map:needles,alphaTest:.32}),1400);
  const trunks=new T.InstancedMesh(tree.wood,new T.MeshBasicMaterial(),trees.count);
  const root=new T.Object3D();
  for(let j=0;j<trees.count;j++){
    const d=174+rand()**1.5*750, x=rand.signed()*1.28*d;
    const y=terrain.at(x,-d);
    root.position.set(x,y-1.6,-d);
    root.rotation.y=rand()*6.28;
    root.scale.setScalar(rand.range(.74,1.32));
    root.updateMatrix();
    trees.setMatrixAt(j,root.matrix);
    const c=forest.clone().multiplyScalar(rand.range(.45,1.14));
    trees.setColorAt(j,c.lerp(veil(x,y,-d),1-.97*transmission(air,root.position.length(),0,y)**1.31));
  }
  trunks.instanceMatrix=trees.instanceMatrix;
  trunks.instanceColor=trees.instanceColor;
  scene.add(trees,trunks);
}
sky.update(state);
renderer.render(atmosphere,camera);
const plate=document.createElement('canvas');
const w=plate.width=renderer.domElement.width, h=plate.height=renderer.domElement.height;
const ctx=plate.getContext('2d');
const center=sun.clone().project(camera);
const sx=(1+center.x)*w/2, sy=(1-center.y)*h/2;
function glow(radius,stops) {
  const halo=ctx.createRadialGradient(sx,sy,0,sx,sy,radius);
  for(const [t,color] of stops) halo.addColorStop(t,color);
  ctx.fillStyle=halo;
  ctx.fillRect(0,0,w,h);
}
ctx.drawImage(renderer.domElement,0,0);
ctx.filter='blur(3px) sepia(27%) saturate(124%)';
ctx.drawImage(renderer.domElement,0,0);
ctx.filter='none';
ctx.globalCompositeOperation='screen';
glow(680,[[0,'#ffb34e99'],[.47,'#ff882d3b'],[1,'#ff883300']]);
sky.dispose();
renderer.setClearColor(0,0);
renderer.render(scene,camera);
ctx.globalCompositeOperation='source-over';
ctx.filter='blur(0.52px)';
ctx.drawImage(renderer.domElement,0,0);
ctx.filter='none';
ctx.globalCompositeOperation='screen';
glow(180,[[0,'#fffceeff'],[.045,'#fff7cdff'],[.09,'#ffcd76cc'],[.25,'#ffae486f'],[.55,'#ff862629'],[1,'#ff762000']]);
// The sunlit air also catches the tips of the nearest treeline.
glow(310,[[0,'#ffb75a47'],[.52,'#ff903127'],[1,'#ff862500']]);
const horizon=plate.toDataURL('image/webp',.95);

const bed=new T.Scene();
renderer.setSize(512,512);
const top=new T.OrthographicCamera(-1,1,1,-1,.1,8);
top.position.y=4;
top.up.set(0,0,-1);
top.lookAt(0,0,0);
const soil=createSurfaces({layers:['tilth'],size:[2.2,2.2],quality:'medium',cell:.04,wetness:.18});
const light=new T.DirectionalLight(0xffe6bf,1.55);
light.position.set(1,2,-2);
bed.add(soil.group,light,new T.AmbientLight(0xffffff,1.1));
renderer.render(bed,top);
window.tiles={horizon,soil:renderer.domElement.toDataURL('image/webp',.9)};
