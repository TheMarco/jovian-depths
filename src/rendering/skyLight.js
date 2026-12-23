import { DataTexture, HalfFloatType, LinearFilter, RepeatWrapping, RGBAFormat, ClampToEdgeWrapping, Vector3, Vector4, WebGLRenderTarget } from 'three';
import { shadowLookup } from '../shaders/volumetricClouds.js';

/**
 * Lights the animals and the probe with the sky that surrounds them.
 *
 * The painting behind the clouds is also their light. The pipeline keeps three
 * small maps of it in scene light, all equirectangular and turned to the world:
 *   mirror  what a polished skin reflects
 *   soft    the same, blurred: dull reflections, and the air in front of them
 *   fill    all the light that falls on a surface facing a direction
 * It also shares the volume of cloud shadows, so a bank that hides the sun
 * hides it from an animal too. `fadeIn` is the share of the painting that is
 * up. Without one, the biome's own colours light the scene as before.
 */
const grey = new DataTexture(new Uint8Array([90, 90, 90, 255]), 1, 1);
grey.needsUpdate = true;

export const skyLight = {
  uEnvMirror: { value: grey },
  uEnvSoft: { value: grey },
  uEnvFill: { value: grey },
  uEnv: { value: new Vector4(0, 1, 0, 0) }, // share of the painting, its brightness, cloud shadows on
  uShadeAtlas: { value: grey },
  uShadeEye: { value: new Vector3() },      // camera in cloud space
  uShadeShift: { value: new Vector3() },    // from the scene to cloud space
};

const target = (w, h) => new WebGLRenderTarget(w, h, {
  type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter,
  wrapS: RepeatWrapping, wrapT: ClampToEdgeWrapping, depthBuffer: false, stencilBuffer: false,
});
export const makeSkyTargets = () => ({ mirror: target(128, 64), soft: target(64, 32), fill: target(32, 16) });

/** Gathers the light of the whole sky for each direction a surface can face. */
export const SKY_FILL_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;
uniform sampler2D uSoft;
void main() {
  float turn = vUv.x * 6.2831853, rise = (vUv.y - 0.5) * 3.14159265;
  vec3 n = vec3(sin(turn) * cos(rise), sin(rise), -cos(turn) * cos(rise));
  vec3 side = normalize(abs(n.y) < 0.95 ? cross(n, vec3(0.0, 1.0, 0.0)) : vec3(1.0, 0.0, 0.0)), up = cross(side, n);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 96; i++) {
    float r2 = (float(i) + 0.5) / 96.0, a = float(i) * 2.3999632, r = sqrt(r2);
    vec3 d = n * sqrt(1.0 - r2) + r * (cos(a) * side + sin(a) * up);
    sum += textureLod(uSoft, vec2(atan(d.x, -d.z) / 6.2831853, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.14159265), 0.0).rgb;
  }
  fragColor = vec4(sum / 96.0, 1.0);
}
`;

/**
 * For the fragment shaders of everything solid. Call `gatherLight` first: it
 * works out the light at this point, which then stands in for the biome's fixed
 * colours.
 */
export const SKY_LIGHT_GLSL = /* glsl */ `
uniform sampler2D uEnvMirror;
uniform sampler2D uEnvSoft;
uniform sampler2D uEnvFill;
uniform sampler2D uShadeAtlas;
uniform vec4 uEnv;
uniform vec3 uShadeEye;
uniform vec3 uShadeShift;

${shadowLookup('shadeAt', 'uShadeAtlas', 'uShadeEye')}

const vec3 ENV_LUMA = vec3(0.2126, 0.7152, 0.0722);
vec3 sunLight;     // sunlight, with the clouds that stand in its way
vec3 fillTop;      // light from the sky and the clouds on this side of the body
vec3 fillBottom;
vec3 mirrorHigh;   // what the skin reflects here
vec3 mirrorLow;
vec3 airTone;      // the air between here and the camera
vec3 behindGlow;   // the light that comes round the edge from behind
float sunOpen;     // 1 in the open, 0 in the shade of a cloud
float skyOpen;
float glowEase;    // living light pales in broad daylight

vec2 envAt(vec3 d) {
  return vec2(atan(d.x, -d.z) / 6.2831853, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.14159265);
}
vec3 envMirror(vec3 r, float rough) {
  vec2 at = envAt(r);
  return mix(textureLod(uEnvMirror, at, 0.0).rgb, textureLod(uEnvSoft, at, 0.0).rgb, rough) * uEnv.y;
}

void gatherLight(vec3 at, vec3 n, vec3 v, vec3 toSun, vec3 sun, vec3 zenith, vec3 horizon, vec3 top, vec3 bottom, vec3 fog, float rough) {
  sunOpen = 1.0;
  skyOpen = 1.0;
  if (uEnv.z > 0.5) {
    // Read a little way off the skin, towards the light.
    vec4 shade = shadeAt(at + uShadeShift + n * 6.0 + toSun * 10.0, length(at - cameraPosition));
    sunOpen = exp(-0.053 * (shade.r + shade.b * 20.0));
    skyOpen = 0.35 + 0.65 * shade.a;
  }
  sunLight = sun * (0.10 + 0.90 * sunOpen);
  fillTop = top * skyOpen;
  fillBottom = bottom;
  mirrorHigh = zenith;
  mirrorLow = horizon;
  airTone = mix(fog * 0.60, horizon * 0.56, 0.44);
  behindGlow = sun * 0.2;
  glowEase = 1.0;
  if (uEnv.x > 0.001) {
    vec3 tone = textureLod(uEnvSoft, envAt(toSun), 0.0).rgb;
    tone /= max(dot(tone, ENV_LUMA), 0.0001);
    sunLight = mix(sunLight, dot(sun, ENV_LUMA) * mix(vec3(1.0), tone, 0.85) * (0.08 + 0.92 * sunOpen), uEnv.x);
    vec3 fill = textureLod(uEnvFill, envAt(n), 0.0).rgb * uEnv.y * skyOpen;
    fillTop = mix(fillTop, fill * 1.45, uEnv.x);
    fillBottom = mix(fillBottom, fill * 1.45, uEnv.x);
    vec3 seen = envMirror(reflect(-v, n), rough);
    mirrorHigh = mix(mirrorHigh, seen * 1.9, uEnv.x);
    mirrorLow = mix(mirrorLow, seen * 2.2, uEnv.x);
    // Keep to the colours near the horizon, as the haze over the clouds does.
    float rise = asin(clamp(-v.y, -1.0, 1.0));
    rise = min(rise, 0.10 + 0.35 * (rise - 0.10));
    vec3 air = textureLod(uEnvSoft, vec2(atan(-v.x, v.z) / 6.2831853, 0.5 + rise / 3.14159265), 0.0).rgb * uEnv.y;
    // Far away, a body turns into the sky behind it, so the air in front of it follows that sky.
    vec3 beyond = textureLod(uEnvSoft, envAt(-v), 0.0).rgb * uEnv.y;
    air = mix(air, beyond, 0.40);
    air *= min(1.0, 0.45 + 0.55 * dot(beyond, ENV_LUMA) / max(dot(air, ENV_LUMA), 0.0001));
    airTone = mix(airTone, air, uEnv.x);
    // Light bends a little round a soft edge, so look past it, not through it.
    behindGlow = mix(behindGlow, envMirror(normalize(-v + n * 0.35), 1.0), uEnv.x);
    float day = dot(textureLod(uEnvFill, vec2(0.0, 0.5), 0.0).rgb + textureLod(uEnvFill, vec2(0.5, 0.5), 0.0).rgb, ENV_LUMA) * 0.5 * uEnv.y;
    glowEase = mix(1.0, max(0.22, 1.0 / (1.0 + 3.2 * day)), uEnv.x);
  }
}

// What the air takes away and adds between a point and the camera.
vec3 throughAir(vec3 c, float dist, float perMetre) {
  vec3 left = exp(-vec3(0.84, 0.98, 1.24) * perMetre * mix(1.0, 2.1, uEnv.x) * dist);
  return c * left + airTone * (vec3(1.0) - left);
}
`;
