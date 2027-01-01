// Turns head, upper body and one arm of a skinned figure after skinning, so no
// clips per direction are needed. For the crowd and for shaders of your own.
import { DataTexture, FloatType, NearestFilter, Quaternion, RGBAFormat, Vector3 } from 'three';

export { jointAngles } from './angles.js';
export { createRig } from './rig.js';

export const TEXELS = 9; // of one figure
const ROW_WIDTH = TEXELS * 200;
const HEAD_LIMIT = 1.3;
const HEAD_COS = Math.cos(HEAD_LIMIT / 2);

/**
 * Vertex shader part. Declare nothing yourself: it brings the sampler
 * `crowdTurns`. Call `crowdTurnJoints( matrix, row, joints )` with the blended
 * bone matrix of the vertex (figure space), the row that `write` returned minus
 * one, and the shares of upper body, head, arm and forearm in this vertex.
 * Rows below zero change nothing. Use the matrix for position and normal, and
 * in the depth material too.
 */
export const TURNS_GLSL = /* glsl */`
uniform highp sampler2D crowdTurns;

vec4 crowdTurn( const in int row, const in int texel ) {
	int i = row * ${TEXELS} + texel;
	int width = textureSize( crowdTurns, 0 ).x;
	return texelFetch( crowdTurns, ivec2( i % width, i / width ), 0 );
}

// Turns a matrix about a pivot. A share scales the angle, so a neck twists evenly.
void crowdRotate( inout mat4 m, vec4 q, const in vec3 pivot, const in float share ) {
	q = normalize( mix( vec4( 0.0, 0.0, 0.0, 1.0 ), q, share ) );
	vec3 a = q.xyz * 2.0;
	mat3 r = mat3(
		1.0 - a.y * q.y - a.z * q.z, a.x * q.y + a.z * q.w, a.x * q.z - a.y * q.w,
		a.x * q.y - a.z * q.w, 1.0 - a.x * q.x - a.z * q.z, a.y * q.z + a.x * q.w,
		a.x * q.z + a.y * q.w, a.y * q.z - a.x * q.w, 1.0 - a.x * q.x - a.y * q.y );
	m[ 0 ].xyz = r * m[ 0 ].xyz;
	m[ 1 ].xyz = r * m[ 1 ].xyz;
	m[ 2 ].xyz = r * m[ 2 ].xyz;
	m[ 3 ].xyz = r * ( m[ 3 ].xyz - pivot ) + pivot;
}

void crowdTurnJoints( inout mat4 m, const in int row, const in vec4 joints ) {
	if ( row < 0 ) return;
	if ( joints.w > 0.0 ) crowdRotate( m, crowdTurn( row, 7 ), crowdTurn( row, 8 ).xyz, joints.w );
	if ( joints.z > 0.0 ) crowdRotate( m, crowdTurn( row, 5 ), crowdTurn( row, 6 ).xyz, joints.z );
	if ( joints.y > 0.0 ) crowdRotate( m, crowdTurn( row, 3 ), crowdTurn( row, 4 ).xyz, joints.y );
	if ( joints.x > 0.0 ) crowdRotate( m, crowdTurn( row, 1 ), crowdTurn( row, 2 ).xyz, joints.x );
}
`;

const clamp = (x, low, high) => (x < low ? low : x > high ? high : x);

/** Room for the turned joints of `count` figures. Rows are given out anew for every picture. */
export function createTurns(count) {
  if (!Number.isInteger(count) || count < 0 || count > 200000) throw new RangeError('crowd: count must be an integer from 0 to 200000');
  const data = new Float32Array(ROW_WIDTH * Math.max(1, Math.ceil((count * TEXELS) / ROW_WIDTH)) * 4);
  const texture = new DataTexture(data, ROW_WIDTH, data.length / 4 / ROW_WIDTH, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  const ranges = []; // reused
  let rows = 0;

  const turnBody = new Quaternion();
  const turnHead = new Quaternion();
  const turnArm = new Quaternion();
  const turnFore = new Quaternion();
  const lean = new Quaternion();
  const undo = new Quaternion();
  const unit = new Quaternion();
  const axisX = new Vector3(1, 0, 0);
  const axisY = new Vector3(0, 1, 0);
  const axisZ = new Vector3(0, 0, 1);
  const wish = new Vector3();
  const now = new Vector3();
  const part = (q, share) => { if (share < 1) q.copy(unit.identity().slerp(q, share)); };
  const put = (o, q) => { data[o] = q.x; data[o + 1] = q.y; data[o + 2] = q.z; data[o + 3] = q.w; };
  const pivot = (o, v) => { data[o] = v.x; data[o + 1] = v.y; data[o + 2] = v.z; };

  return {
    texture,
    get rows() { return rows; },
    /** Before the first figure of a picture. */
    begin() { rows = 0; },
    /**
     * Turns one figure. `rig` holds places of the pose as it is drawn now, in
     * figure space: `spine`, `neck`, `front` (where the head looks, unit
     * length), `shoulder`, `elbow`, `hand`; null for what the figure has not.
     * Returns the row plus one, or 0 if there is nothing to turn and no `keep`.
     */
    write(answer, rig, keep = false) {
      const { look, yaw, pitch, arm } = answer;
      if (!keep && !(look > 0.001) && !(arm > 0.001) && !(answer.lean > 0.001)) return 0;
      if (rows >= count) throw new RangeError('crowd: more turned figures than createTurns was made for');
      const o = rows * TEXELS * 4;
      data.fill(0, o, o + TEXELS * 4);
      turnBody.identity(); turnHead.identity(); turnArm.identity(); turnFore.identity();
      if (rig) {
        if (rig.spine) {
          turnBody.setFromAxisAngle(axisY, clamp(yaw * answer.bend, -0.7, 0.7) * look);
          turnBody.multiply(lean.setFromAxisAngle(axisX, -clamp(pitch * answer.bend * 0.7, -0.15, 0.3) * look + answer.lean));
          if (answer.roll) turnBody.multiply(lean.setFromAxisAngle(axisZ, answer.roll));
          pivot(o + 8, rig.spine);
        }
        undo.copy(turnBody).invert();
        if (look > 0 && rig.neck) {
          wish.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(undo);
          turnHead.setFromUnitVectors(rig.front, wish);
          const w = Math.abs(turnHead.w);
          part(turnHead, w < HEAD_COS ? (look * HEAD_LIMIT) / (2 * Math.acos(w)) : look);
          pivot(o + 16, rig.neck);
        }
        if (arm > 0 && rig.shoulder && rig.hand) {
          if (rig.elbow) {
            wish.subVectors(rig.hand, rig.elbow).normalize();
            now.subVectors(rig.elbow, rig.shoulder).normalize();
            turnFore.setFromUnitVectors(wish, now);
            part(turnFore, arm * 0.92);
            pivot(o + 32, rig.elbow);
          } else now.subVectors(rig.hand, rig.shoulder).normalize();
          wish.set(answer.armX, answer.armY, answer.armZ).applyQuaternion(undo);
          turnArm.setFromUnitVectors(now, wish);
          part(turnArm, arm);
          pivot(o + 24, rig.shoulder);
        }
      }
      put(o + 4, turnBody); put(o + 12, turnHead); put(o + 20, turnArm); put(o + 28, turnFore);
      return ++rows;
    },
    /** Four numbers of a row for your own use, `crowdTurn( row, 0 )` in the shader. */
    note(row, a, b, c, d) {
      const o = (row - 1) * TEXELS * 4;
      data[o] = a; data[o + 1] = b; data[o + 2] = c; data[o + 3] = d;
    },
    /** After the last figure of a picture: marks the used part for upload. */
    finish() {
      if (!rows) return;
      texture.clearUpdateRanges();
      // three uploads a range as one line of the texture.
      for (let y = 0; y * ROW_WIDTH < rows * TEXELS; y++) {
        const range = ranges[y] ??= { start: 0, count: 0 };
        range.start = y * ROW_WIDTH * 4;
        range.count = Math.min(ROW_WIDTH, rows * TEXELS - y * ROW_WIDTH) * 4;
        texture.updateRanges.push(range);
      }
      texture.needsUpdate = true;
    },
    dispose() { texture.dispose(); },
  };
}
