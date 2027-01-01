import * as T from 'three';
import { MeshLambertNodeMaterial } from 'three/webgpu';
import { attribute, materialColor, uniform, vec4 } from 'three/tsl';
import { flowers, nearCount, landingHeading, monarchSize, legTip, tongueTip } from './flight.js';
import { panoramaGeometry } from './backdrop.js';

async function readMeadow() {
  const response = await fetch('./meadow.bin');
  if (!response.ok) throw new Error('Missing meadow build');
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const length = new DataView(bytes).getUint32(0,true);
  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,length)));
  const base = Math.ceil((length+4)/4)*4;
  function data(Type,[offset,count]) {
    return new Type(bytes,base+offset,count);
  }
  return {...manifest,data};
}

export async function valley(scene,renderer,film=false,sunDirection) {
  const loader = new T.TextureLoader();
  const [{sun,batches,data},horizon,soil] = await Promise.all([
    readMeadow(),loader.loadAsync('./horizon.webp'),loader.loadAsync('./soil.webp'),
  ]);
  sunDirection?.copy(sun);
  horizon.colorSpace = soil.colorSpace = T.SRGBColorSpace;
  const sky = new T.Mesh(panoramaGeometry(),new T.MeshBasicMaterial({map:horizon,fog:false}));
  scene.add(sky);
  soil.wrapS = soil.wrapT = T.RepeatWrapping;
  soil.repeat.set(22,11.5);
  const material = new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  material.color.setScalar(3);
  const perches = [];
  const contact=uniform(0);
  function perchMaterial(geometry) {
    const tips=[legTip(-1,-1),legTip(-1,1),legTip(1,-1),legTip(1,1),tongueTip];
    const p=geometry.attributes.position,ao=new Float32Array(p.count),q=new T.Vector3();
    for(let i=0;i<p.count;i++) {
      q.fromBufferAttribute(p,i).applyAxisAngle(T.Object3D.DEFAULT_UP,-landingHeading).divideScalar(monarchSize);
      if(Math.abs(q.y)>.1) continue;
      let value=.41*Math.exp(-((q.x/.106)**2+(q.z/.25)**2));
      for(const [x,,z] of tips) value+=.68*Math.exp(-(((q.x-x)**2+(q.z-z)**2)/.0006));
      ao[i]=Math.min(.88,value)*Math.exp(-((q.y/.058)**2));
    }
    geometry.setAttribute('occlusion',new T.BufferAttribute(ao,1));
    const m=new MeshLambertNodeMaterial({vertexColors:true,side:T.DoubleSide});
    m.colorNode=vec4(materialColor.rgb.mul(attribute('occlusion').mul(contact).oneMinus()),materialColor.a);
    return m;
  }
  const transform = new T.Object3D();
  const tint=new T.Color();
  // Thin leaves glow most when viewed along the low sun direction.
  function transmission(position) {
    const dx=position.x, dz=5.2-position.z;
    const facing=Math.max(0,(dx*sun.x-dz*sun.z)/Math.hypot(dx,dz));
    const glow=facing**14;
    return tint.setRGB(.42+glow*1.14,.6+glow*.63,.79+glow*.22);
  }
  for (const [index,batch] of batches.entries()) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(data(Float32Array,batch.position),3));
    geometry.setIndex(new T.BufferAttribute(data(Uint16Array,batch.index),1));
    geometry.setAttribute('normal',new T.BufferAttribute(data(Int8Array,batch.normal),3,true));
    if (!index) {
      const uv = [];
      const p = geometry.attributes.position;
      for(let i=0;i<p.count;i++) uv.push(p.getX(i)/44,-p.getZ(i)/23);
      geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      const bed=new T.Mesh(geometry,new T.MeshLambertMaterial({map:soil,color:0x435129}));
      bed.receiveShadow=true;
      scene.add(bed);
      continue;
    }
    geometry.setAttribute('color',new T.BufferAttribute(data(Uint8Array,batch.color),batch.channels,true));
    const plants = data(Float32Array,batch.plants);
    if (batch.perch>=0) {
      const flower = new T.Mesh(geometry,batch.perch===3?perchMaterial(geometry):material.clone());
      flower.material.transparent=true;
      flower.material.forceSinglePass=true;
      flower.position.fromArray(flowers[batch.perch]);
      flower.material.color.copy(transmission(flower.position)).multiplyScalar(3.55);
      perches[batch.perch]=flower;
      flower.castShadow=flower.receiveShadow=true;
      scene.add(flower);
      continue;
    }
    const patch = new T.InstancedMesh(geometry,material,plants.length/5);
    for(let i=0;i<plants.length;i+=5) {
      transform.position.fromArray(plants,i);
      transform.rotation.y=plants[i+3];
      transform.scale.setScalar(plants[i+4]);
      transform.updateMatrix();
      patch.setMatrixAt(i/5,transform.matrix);
      patch.setColorAt(i/5,transmission(transform.position));
    }
    patch.castShadow=batch.casts;
    patch.receiveShadow=true;
    scene.add(patch);
  }
  scene.fog=new T.FogExp2(0xe6b79f,.0095);
  const light=new T.DirectionalLight(0xffce8a,4.4);
  light.position.copy(sun).multiplyScalar(15);
  // The meadow is static apart from the slight compression at six heads.
  renderer.shadowMap.enabled=true;
  light.castShadow=true;
  light.shadow.mapSize.set(1536,768).multiplyScalar(film?2:1);
  renderer.shadowMap.type=film ? T.PCFShadowMap : T.BasicShadowMap;
  Object.assign(light.shadow.camera,{left:-7,right:7,bottom:-2,top:2.5,near:1,far:28});
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.normalBias=.003;
  light.shadow.autoUpdate=film;
  light.shadow.needsUpdate=true;
  scene.add(light,new T.HemisphereLight(0xffeac9,0x888096,1.51));
  // Only low flights can cast onto the visible grass. High ones project
  // behind the camera at this solar elevation.
  const tile=document.createElement('canvas');
  tile.width=tile.height=64;
  const c=tile.getContext('2d'), g=c.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'#00000048');g.addColorStop(1,'#00000000');
  c.fillStyle=g;c.fillRect(0,0,64,64);
  const shadows=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({map:new T.CanvasTexture(tile),transparent:true,fog:false,depthWrite:false}),nearCount);
  shadows.frustumCulled=false;
  scene.add(shadows);
  const matrix=new T.Matrix4(), extent=new T.Vector3();
  const azimuth=Math.atan2(sun.x,sun.z);
  return (birds,count)=>{
    contact.value=Math.max(0,Math.min(1,((birds[3]?.rest??0)-.83)/.17));
    perches.forEach((head,i)=>{
      const dip=birds[i].dip || 0;
      head.position.y=flowers[i][1]-dip;
      head.scale.y=1-dip/flowers[i][1];
    });
    shadows.count=0;
    for(let i=0;i<Math.min(nearCount,count);i++) {
      const b=birds[i], s=b.size*2.35;
      const travel=(b.y-.38)/sun.y;
      const z=b.z-sun.z*travel;
      if(z>6) continue;
      matrix.makeRotationY(azimuth).scale(extent.set(s,1,s/sun.y))
        .setPosition(b.x-sun.x*travel,.38,z);
      shadows.setMatrixAt(shadows.count++,matrix);
    }
    shadows.instanceMatrix.needsUpdate=true;
  };
}
