import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from 'crowdedjs';
import { legTip, tongueTip } from './flight.js';

const black=0x1b141b, pearl=0xfff5df;
const v=a=>new T.Vector3(...a);

// Merge the markings and the silhouette into one rigid part. Only the six
// butterflies that land need hairs, eyes and moving feeding parts.
export function addBody(body,detailed) {
  const parts=[];
  const shell=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  function add(geometry,color) {
    const shade=new T.Color(color);
    const rgb=new Float32Array(geometry.attributes.position.count*3);
    for(let i=0;i<rgb.length;i+=3) shade.toArray(rgb,i);
    geometry.setAttribute('color',new T.BufferAttribute(rgb,3));
    parts.push(geometry);
  }
  function ellipsoid(point,r,ry=r,rz=r,color=black,n=6) {
    add(new T.SphereGeometry(1,n,Math.max(3,Math.floor(n*.65))).scale(r,ry,rz).translate(...point),color);
  }
  function line(a,b,r,color=black) {
    add(new T.TubeGeometry(new T.LineCurve3(v(a),v(b)),1,r,detailed?5:3),color);
  }
  function finish(name,material=shell) {
    const mesh=new T.Mesh(mergeGeometries(parts),material);
    mesh.name=name;
    body.add(mesh);
    parts.length=0;
    return mesh;
  }
  const rings=detailed?14:7;
  if(detailed) {
    for(const s of [-1,1]) {
      const eye=[s*.046,.001,.256];
      const lens=new T.IcosahedronGeometry(1,12).scale(.023,.035,.031).translate(...eye);
      lens.setIndex(Array.from({length:lens.attributes.position.count},(_,i)=>i));
      add(lens,0x302628);
      const color=lens.attributes.color;
      const rand=createRandom(504);
      for(let i=0;i<color.count;i+=3) {
        const q=rand.range(.57,1.32);
        for(let k=i;k<i+3;k++) color.setXYZ(k,color.getX(k)*q,color.getY(k)*q,color.getZ(k)*q);
      }
      ellipsoid([s*.064,.018,.267],.0032,.004,.004,pearl,7);
    }
    finish('eyes',new T.MeshPhongMaterial({vertexColors:true,shininess:42,specular:0x99969a}));
    for(let i=0;i<9;i++) {
      const z=-.018-.045*i;
      const r=.042*Math.sqrt(1-((z+.157)/.28)**2);
      ellipsoid([0,0,z],r,r,.046,i%2?0x332625:0x291e1e,15);
    }
  } else ellipsoid([0,0,-.17],.04,.04,.26,0x211920,rings);
  ellipsoid([0,0,.104],.069,.068,.134,black,rings);
  ellipsoid([0,-.003,.243],.055,.052,.061,black,rings);
  if(detailed) {
    const rand=createRandom(770);
    for(const white of [false,true]) {
      const coat=fuzz(white);
      add(coat,white?pearl:0x543d32);
      const color=coat.attributes.color;
      // Feather the roots into the cuticle, leave a lighter sunward tip.
      for(let i=0;i<color.count;i+=3) {
        const value=rand.range(.56,1.28);
        for(let k=i;k<i+3;k++) {
          const q=k===i+2?1.3*value:.64*value;
          color.setXYZ(k,color.getX(k)*q,color.getY(k)*q,color.getZ(k)*q);
        }
      }
    }
  }

  for(const s of [-1,1]) {
    const socket=[s*.022,.022,.275], end=[s*.171,.125,.595];
    if(detailed) {
      const curve=new T.QuadraticBezierCurve3(v(socket),v([s*.081,.115+s*.026,.42]),v(end));
      add(new T.TubeGeometry(curve,14,.0035,5),black);
      ellipsoid(end,.010,.011,.029,black,8);
      // Nymphalids carry a reduced, folded pair of brush legs.
      const elbow=[s*.045,-.072,.187],wrist=[s*.041,-.055,.222];
      line([s*.028,-.037,.139],elbow,.0065);
      line(elbow,wrist,.005,0xd9c4aa);
      ellipsoid(wrist,.006,.007,.011,0xeedec5);
    } else {
      line(socket,end,.006);
      ellipsoid(end,.012,.012,.022,black,4);
    }
  }
  if(detailed) finish('markings');
  for(const side of [-1,1]) for(const i of [-1,1]) {
    const hip=[side*.03,-.034,.077+i*.046];
    const knee=detailed?[side*.119,-.055,.029+i*.157]:[side*.095,-.055,.04+i*.138+side*.033];
    const ankle=detailed?[side*.112,-.131,.009+i*.124]:[side*.148,-.131,i*.105+side*.031];
    const tip=legTip(side,i,detailed);
    line(hip,knee,detailed?.009:.011);
    line(knee,ankle,.008);
    if(detailed) {
      const toe=[tip[0]*1.1,tip[1]+.007,tip[2]*1.14];
      line(ankle,toe,.0049);
      line(toe,tip,.0037);
      ellipsoid(tip,.0042);
      ellipsoid(knee,.012);
      ellipsoid(ankle,.008);
      line(knee,v(knee).lerp(v(ankle),.22).toArray(),.0086,pearl);
    } else line(ankle,tip,.0055);
  }
  const legs=finish('legs');
  if(!detailed) return [];
  legs.rotation.x=.52;
  legs.scale.y=.74;

  // Anchor at the mouth so the tongue retracts into the head during flight.
  const mouth=v([0,-.025,.279]);
  const path=new T.CatmullRomCurve3([mouth,v([0,-.081,.308]),v([0,-.123,.257]),
    v([0,-.132,.151]),v(tongueTip)]);
  add(new T.TubeGeometry(path,25,.0035,5).translate(...mouth.clone().negate().toArray()),black);
  const tongue=finish('proboscis');
  tongue.position.copy(mouth);
  tongue.scale.setScalar(.06);
  return [
    new T.NumberKeyframeTrack('legs.rotation[x]',[0,1.2],[0,0]),
    new T.NumberKeyframeTrack('legs.scale[y]',[0,1.2],[1,1]),
    new T.VectorKeyframeTrack('proboscis.scale',[0,1.2],[1,1,1,1,1,1]),
  ];
}

// Short swept guard hairs. White tufts grow out of the same shells, not
// spheres floating over the coat. Each hair fans out from a darker root.
function fuzz(white) {
  const rand=createRandom(white?658:354),pos=[],tri=[];
  function hair(angle,z,r,h,w) {
    const x=Math.cos(angle),y=Math.sin(angle),lean=rand.signed()*.68*h;
    const i=pos.length/3;
    pos.push(x*r-y*w,y*r+x*w,z, x*r+y*w,y*r-x*w,z,
      x*(r+h)-y*lean,y*(r+h)+x*lean,z-h*rand.range(.37,1.1));
    tri.push(i,i+1,i+2);
  }
  for(const [centre,r,length] of [[.104,.068,.134],[.243,.052,.061],[-.157,.042,.28]]) {
    const abdomen=centre<0,head=centre>.2;
    function tuft(a,t) {
      if(Math.abs(t)>=.96) return;
      const radius=Math.sqrt(1-t*t)*r;
      const h=rand.range(.007,.018)*(abdomen||head?.66:1);
      hair(a,centre+t*length,radius-.003,h+(white?.003:0),white?.0017:.0011);
    }
    if(white) {
      const spots=abdomen?Array.from({length:8},(_,i)=>[-.33,.36-.16*i,.008]):
        head?[[.91,.42,.009],[-.86,.48,.008],[-.53,-.51,.009]]:
          [[.32,.54,.014],[-.39,.4,.011],[-.05,.02,.008],[-.5,-.24,.012],[.08,-.64,.008]];
      for(const s of [-1,1]) for(const [a,t,size] of spots) for(let i=0;i<65;i++) {
        const phi=rand()*6.28,d=Math.sqrt(rand())*size;
        const angle=a+d*Math.cos(phi)/r;
        tuft(s<0?Math.PI-angle:angle,t+d*Math.sin(phi)/length);
      }
    } else {
      const count=abdomen?1050:head?710:3750;
      for(let i=0;i<count;i++) tuft(rand()*6.28,rand.signed()*.92);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(tri.length*2),2));
  g.setIndex(tri);
  g.computeVertexNormals();
  return g;
}
