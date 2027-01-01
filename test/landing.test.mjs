import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { poseVertex } from 'crowdedjs';
import { landingFlower } from '../tools/bake/meadow.mjs';
import { flowers, landingHeading, legTip, monarchSize, tongueTip } from '../demo/flight.js';
import { monarch } from '../demo/wing.js';

const tips=[legTip(-1,-1),legTip(-1,1),legTip(1,-1),legTip(1,1),tongueTip];

test('opaque margins and a planted feeding pose throughout the wing fold',()=>{
  const models=monarch(new T.Texture());
  for(const model of Object.values(models)) {
    for(const {material} of model.levels[0].parts.slice(-2)) {
      assert.ok(!material.transparent && material.opacity===1 && material.alphaTest>0);
    }
  }
  const model=models.feeding;
  const parts=model.levels[0].parts;
  const pose={clip:'left',time:0,clipB:'settle',timeB:0,mix:1};
  const p=new T.Vector3(), tip=new T.Vector3();
  for(const [j,end] of tips.entries()) {
    const part=parts.find(p=>p.mesh.name===(j===4?'proboscis':'legs'));
    tip.fromArray(end);
    for(let i=0;i<=12;i++) {
      pose.timeB=i/12;
      let gap=Infinity;
      for(let k=0;k<part.geometry.attributes.position.count;k++) {
        poseVertex(model,part,k,pose,p);
        gap=Math.min(gap,p.distanceTo(tip));
      }
      assert.ok(gap*monarchSize<.0008,'tip detached from floret');
    }
    if(j===4) {
      pose.mix=0;
      for(let k=0;k<part.geometry.attributes.position.count;k++) {
        poseVertex(model,part,k,pose,p);
        assert.ok(p.y>-.06,'tongue did not retract');
      }
    }
  }
  for(const model of Object.values(models)) model.dispose();
});

test('four feet and the tongue touch real florets on all six loaded crowns',()=>{
  const material=new T.MeshBasicMaterial({side:T.DoubleSide});
  const ray=new T.Raycaster();
  ray.ray.direction.set(0,-1,0);
  for(const [i,[,height]] of flowers.entries()) {
    const geometry=landingFlower(i,i*.61);
    geometry.computeBoundingBox();
    assert.ok(geometry.boundingBox.max.y<.012, 'the crown must stay under the wings');
    const mesh=new T.Mesh(geometry,material);
    for(const dip of [0,.013,.026]) {
      mesh.scale.y=1-dip/height;
      mesh.position.y=height-dip;
      mesh.updateMatrixWorld();
      for(const tip of tips) {
        ray.ray.origin.fromArray(tip).multiplyScalar(monarchSize)
          .applyAxisAngle(new T.Vector3(0,1,0),landingHeading);
        ray.ray.origin.y=height+.05;
        const [hit]=ray.intersectObject(mesh);
        assert.ok(hit && Math.abs(hit.point.y-mesh.position.y)<.0001, 'contact misses flower '+i);
        assert.equal(geometry.attributes.organ.getX(hit.face.a),3);
      }
    }
    geometry.dispose();
  }
  material.dispose();
});
