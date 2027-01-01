import { MeshDepthMaterial, MeshDistanceMaterial } from 'three';
import { TURNS_GLSL } from './body/index.js';

const PARS = /* glsl */`
attribute vec4 crowdIndex;
attribute vec4 crowdWeight;
attribute vec4 crowdA; // frames of the first clip, mix between them, weight of the second clip
#ifdef CROWD_JOINTS
	attribute vec4 crowdB; // frames of the second clip, mix between them, row of the reaction or 0
	attribute vec4 crowdJoints; // share of upper body, head, arm, forearm
#else
	attribute vec3 crowdB; // frames of the second clip, mix between them
#endif
uniform highp sampler2D crowdPoses;
uniform int crowdStride;

void crowdAdd( const in int frame, const in float share, inout vec4 r0, inout vec4 r1, inout vec4 r2 ) {
	int width = textureSize( crowdPoses, 0 ).x;
	for ( int k = 0; k < 4; k ++ ) {
		float w = crowdWeight[ k ] * share;
		if ( w <= 0.0 ) continue;
		int i = frame * crowdStride + int( crowdIndex[ k ] ) * 3;
		ivec2 p = ivec2( i % width, i / width );
		r0 += w * texelFetch( crowdPoses, p, 0 );
		r1 += w * texelFetch( crowdPoses, p + ivec2( 1, 0 ), 0 );
		r2 += w * texelFetch( crowdPoses, p + ivec2( 2, 0 ), 0 );
	}
}

mat4 crowdMatrix() {
	vec4 r0 = vec4( 0.0 );
	vec4 r1 = vec4( 0.0 );
	vec4 r2 = vec4( 0.0 );
	float whole = 1.0;
	#ifdef CROWD_JOINTS
		int row = int( crowdB.w ) - 1;
		if ( row >= 0 ) {
			vec4 extra = crowdTurn( row, 0 );
			whole = 1.0 - extra.w;
			crowdAdd( int( extra.x ), extra.w * ( 1.0 - extra.z ), r0, r1, r2 );
			crowdAdd( int( extra.y ), extra.w * extra.z, r0, r1, r2 );
		}
	#endif
	float second = whole * crowdA.w;
	float first = whole - second;
	crowdAdd( int( crowdA.x ), first * ( 1.0 - crowdA.z ), r0, r1, r2 );
	crowdAdd( int( crowdA.y ), first * crowdA.z, r0, r1, r2 );
	if ( second > 0.0 ) {
		crowdAdd( int( crowdB.x ), second * ( 1.0 - crowdB.z ), r0, r1, r2 );
		crowdAdd( int( crowdB.y ), second * crowdB.z, r0, r1, r2 );
	}
	mat4 m = transpose( mat4( r0, r1, r2, vec4( 0.0, 0.0, 0.0, 1.0 ) ) );
	#ifdef CROWD_JOINTS
		crowdTurnJoints( m, row, crowdJoints );
	#endif
	return m;
}
`;

const NORMAL = /* glsl */`
	objectNormal = mat3( crowdSkin ) * objectNormal;
	#ifdef USE_TANGENT
		objectTangent = mat3( crowdSkin ) * objectTangent;
	#endif
`;

const POSITION = '\n\ttransformed = ( crowdSkin * vec4( transformed, 1.0 ) ).xyz;\n';

function replace(source, search, text) {
  if (!source.includes(search)) throw new Error(`crowd: this material has no ${search}; use a built-in mesh material`);
  return source.replace(search, () => text);
}

/** Adds skinning from the baked texture to a material and keeps a hook it already has. */
function patch(material, model, tint, turns, source = null) {
  const before = source?.onBeforeCompile;
  const mask = tint?.isTexture ? tint : null;
  const tinted = Boolean(tint);
  if (mask && !material.map) throw new Error('crowd: a tint mask needs a material with a colour map');
  material.onBeforeCompile = function compile(shader, renderer) {
    before?.call(this, shader, renderer);
    shader.uniforms.crowdPoses = { value: model.texture };
    shader.uniforms.crowdStride = { value: model.stride };
    if (turns) shader.uniforms.crowdTurns = { value: turns };
    let vertex = replace(shader.vertexShader, '#include <skinning_pars_vertex>',
      `${turns ? `#define CROWD_JOINTS\n${TURNS_GLSL}` : ''}${PARS}${tinted ? 'attribute vec3 crowdTint;\nvarying vec3 vCrowdTint;\n' : ''}`);
    vertex = replace(vertex, 'void main() {', `void main() {\n\tmat4 crowdSkin = crowdMatrix();\n${tinted ? '\tvCrowdTint = crowdTint;\n' : ''}`);
    vertex = vertex.replace('#include <skinnormal_vertex>', () => NORMAL);
    shader.vertexShader = replace(vertex, '#include <skinning_vertex>', POSITION);
    if (!tinted) return;
    shader.uniforms.crowdTintStrength = { value: mask ? 1 : Number(tint) };
    if (mask) shader.uniforms.crowdTintMask = { value: mask };
    const fragment = replace(shader.fragmentShader, 'void main() {',
      `varying vec3 vCrowdTint;\nuniform float crowdTintStrength;\n${mask ? 'uniform sampler2D crowdTintMask;\n' : ''}void main() {`);
    shader.fragmentShader = replace(fragment, '#include <color_fragment>',
      `#include <color_fragment>\n\tdiffuseColor.rgb *= mix( vec3( 1.0 ), vCrowdTint, crowdTintStrength${mask ? ' * texture2D( crowdTintMask, vMapUv ).r' : ''} );\n`);
  };
  const kind = tinted ? (mask ? 'mask' : 'tint') : 'plain';
  material.customProgramCacheKey = () => `crowd:${kind}:${turns ? 'joints' : ''}:${source ? source.customProgramCacheKey() : ''}`;
  return material;
}

/** Copies of a material that skin from the baked texture, for the picture and for both kinds of shadow map. */
export function createCrowdMaterials(source, model, tint, turns = null) {
  return {
    source,
    color: patch(source.clone(), model, tint, turns, source),
    depth: patch(new MeshDepthMaterial(), model, 0, turns),
    distance: patch(new MeshDistanceMaterial(), model, 0, turns),
  };
}
