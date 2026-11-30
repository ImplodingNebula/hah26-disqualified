// Shader source for the scene. Everything is smoothly shaded and softly lit.
// The one printed texture is the halftone on a node, which marks an effect
// that is temporary.
//
// Every ring lives on a horizontal surface (a stratum disc or the floor far
// below), so all of them share one perspective. Nothing is drawn flat on the
// screen.

// A ripple seen from above: a bright crest at radius r, a soft glow around it
// and a short wake trailing behind it on the inside.
const RIPPLE = /* glsl */ `
float ripple(float dd, float r, float w) {
  float x = dd - r;
  float crest = smoothstep(w, 0.0, abs(x));
  float glow = exp(-x * x / (w * w * 14.0)) * 0.32;
  float wake = x < 0.0 ? exp(x / (w * 5.0)) * 0.2 : 0.0;
  return crest + glow + wake;
}
`

const NOISE = /* glsl */ `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}
`

export const BACKGROUND_VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`

// The void behind everything: near-black, with indigo haze gathered along the
// horizon of the floor. It carries no rings and no texture of its own.
export const BACKGROUND_FRAG = /* glsl */ `
uniform vec2 uRes;
uniform float uTime;
uniform float uFlash;      // 1 at an epicentre strike, dying away over about a second
uniform vec3 uFlashCol;    // colour of the change that struck
uniform float uHorizon;    // buffer y of the floor's horizon line
uniform vec3 uInk;
uniform vec3 uHaze;
${NOISE}
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 p = (frag - 0.5 * uRes) / uRes.y;
  float above = p.y - (uHorizon - 0.5 * uRes.y) / uRes.y;

  float n = fbm(vec2(p.x * 1.3 + uTime * 0.008, p.y * 2.4 - uTime * 0.005));
  // Haze is thickest on the horizon, thins quickly into the sky and slowly over the floor.
  float band = exp(-abs(above) * (above > 0.0 ? 3.4 : 1.25));
  vec3 col = uInk + uHaze * band * (0.5 + 0.7 * n);
  col *= 1.0 - 0.45 * smoothstep(0.5, 1.25, length(p * vec2(0.7, 1.0)));

  // When a change strikes, the haze on the horizon takes a trace of its colour and lets it go.
  float swell = uFlash * uFlash * (3.0 - 2.0 * uFlash);
  col += uFlashCol * band * 0.03 * swell;
  col += (hash(frag + fract(uTime) * 91.0) - 0.5) * 0.0012;
  gl_FragColor = vec4(col, 1.0);
}
`

export const FLOOR_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

// The floor far below the structure: the contour lines of a slowly flowing
// surface, like a dark lake seen from above, lit warm directly under the
// stack and cooling into the distance. Light drifts along the lines, a few
// glints come and go, and the shock front of an epicentre strike crosses it,
// flexing the contours as it passes.
export const FLOOR_FRAG = /* glsl */ `
uniform float uTime;
uniform float uFade;
uniform vec3 uCool;
uniform vec3 uWarm;
uniform vec4 uRings[12];   // xy = centre (world xz), z = age (<0 unused), w = strength
uniform vec3 uRingCol[12];
varying vec2 vP;
${NOISE}
${RIPPLE}
void main() {
  float d = length(vP);
  float fog = smoothstep(150.0, 24.0, d);
  if (fog <= 0.0) discard;

  float wave = 0.0;
  float ringA = 0.0;
  vec3 ringC = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float age = uRings[i].z;
    if (age < 0.0) continue;
    float str = uRings[i].w;
    float life = 2.4 + 1.4 * str;
    if (age > life) continue;
    float x = age / life;
    float dd = length(vP - uRings[i].xy);
    // A small ring that stays near the unit above it: reach follows the strength of the hit.
    float r = 0.5 + (1.6 + 4.6 * str) * (1.0 - pow(1.0 - x, 2.6));
    float w = 0.1 + 0.2 * x;
    // Eases in, then fades all the way to nothing by the end of its life.
    float a = smoothstep(0.0, 0.08, x) * (1.0 - x) * (1.0 - x) * (0.45 + 0.55 * str);
    wave += a * smoothstep(w * 5.0, 0.0, abs(dd - r)) * cos((dd - r) * 2.4);
    float band = ripple(dd, r, w) * a;
    ringA += band;
    ringC += uRingCol[i] * band;
  }

  // The surface flows: a slow drift, bent by a second field that itself drifts.
  vec2 q = vP * 0.038 + vec2(uTime * 0.011, -uTime * 0.007);
  vec2 bend = vec2(vnoise(q * 0.7 + vec2(uTime * 0.021, 3.1)), vnoise(q * 0.7 + vec2(8.4, -uTime * 0.018)));
  float h = fbm(q + 0.42 * (bend - 0.5)) + 0.55 * exp(-d * d / 900.0) + wave * 0.035;
  float lv = h * 17.0;
  float aa = max(fwidth(lv), 0.0001);
  float thin = 1.0 - min(abs(fract(lv - 0.5) - 0.5) / aa, 1.0);
  float bold = 1.0 - min(abs(fract(lv * 0.25 - 0.5) - 0.5) * 4.0 / aa / 1.7, 1.0);
  // Where the lines would crowd together (far away, at a grazing angle) they dissolve.
  float keep = smoothstep(0.75, 0.2, aa);

  float warm = exp(-d * d / 620.0);
  vec3 tone = mix(uCool, uWarm, warm);
  // Light travels slowly along the lines, so the surface never sits still.
  float shimmer = 0.72 + 0.28 * sin(lv * 0.9 - uTime * 0.42 + bend.x * 6.2831853);
  vec3 col = tone * (thin * 0.05 + bold * 0.1) * keep * shimmer * (0.55 + 0.45 * warm + 0.5 * min(ringA, 1.0));
  col += uWarm * exp(-d * d / 240.0) * 0.012;

  // Sparse glints on the surface that brighten and die away.
  vec2 cell = floor(vP / 3.4);
  float seed = hash(cell);
  vec2 spot = (fract(vP / 3.4) - 0.5) - (vec2(hash(cell + 3.7), hash(cell + 9.1)) - 0.5) * 0.7;
  float twinkle = pow(max(0.0, sin(uTime * (0.25 + 0.5 * seed) + seed * 40.0)), 6.0);
  col += tone * step(0.9, seed) * smoothstep(0.045, 0.0, length(spot)) * twinkle * 0.22 * keep;

  col += ringC * 0.3;
  gl_FragColor = vec4(col * fog * uFade, 1.0);
}
`

export const STRATUM_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

// One org level: a tinted glass disc with faint contour lines and a bright
// rim. A hit on this level sends one ring across it; the ring's reach follows
// the strength of the hit, so only the epicentre crosses much of the disc.
export const STRATUM_FRAG = /* glsl */ `
uniform float uRadius;
uniform float uFade;
uniform vec3 uTone;
uniform vec4 uRings[8];    // xy = centre (world xz), z = age (<0 unused), w = strength
uniform vec3 uRingCol[8];
varying vec2 vP;
${RIPPLE}
void main() {
  float d = length(vP);
  if (d > uRadius) discard;
  float u = d / uRadius;

  float fill = mix(0.012, 0.075, smoothstep(0.15, 1.0, u));
  float f = abs(fract(d / 1.6 + 0.5) - 0.5) * 1.6;
  float cont = 1.0 - smoothstep(0.0, 0.03, f);
  float rim = 1.0 - smoothstep(0.0, 0.05, abs(uRadius - d - 0.06));

  vec3 col = uTone;
  float alpha = fill + 0.06 * cont;
  col = mix(col, uTone * 1.3 + 0.1, rim);
  alpha = max(alpha, rim * 0.6);

  float ringA = 0.0;
  vec3 ringC = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float age = uRings[i].z;
    if (age < 0.0) continue;
    float str = uRings[i].w;
    float life = 2.2 + 1.8 * str;
    if (age > life) continue;
    float x = age / life;
    float dd = length(vP - uRings[i].xy);
    float r = 0.5 + (1.3 + 6.5 * str) * (1.0 - pow(1.0 - x, 2.6));
    float w = 0.05 + 0.1 * x;
    // Eases in, then fades all the way to nothing by the end of its life.
    float a = ripple(dd, r, w) * smoothstep(0.0, 0.08, x) * (1.0 - x) * (1.0 - x) * (0.3 + 0.6 * str);
    ringA += a;
    ringC += uRingCol[i] * a;
  }
  if (ringA > 0.0001) {
    float k = min(ringA, 1.0);
    col = mix(col, ringC / ringA * 1.15, k);
    alpha = max(alpha, k * 0.8);
  }
  gl_FragColor = vec4(col, alpha * uFade);
}
`

export const NODE_VERT = /* glsl */ `
attribute vec3 bary;
varying vec3 vB;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vB = bary;
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`

// A cut-gem body: every facet is lit flat, facets facing the viewer glow as if
// lit from inside, and the cut edges catch the light. uStipple prints the body
// as a halftone: a halftone node carries an effect that is temporary.
export const NODE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uGain;
uniform float uStipple;
uniform float uPixel;
uniform float uEdge;
varying vec3 vB;
varying vec3 vV;
void main() {
  vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
  if (n.z < 0.0) n = -n;
  vec3 v = normalize(vV);
  float l = clamp(dot(n, normalize(vec3(-0.45, 0.72, 0.52))) * 0.5 + 0.5, 0.0, 1.0);
  float facing = max(dot(n, v), 0.0);
  float rim = pow(max(0.0, 1.0 - facing), 2.2);
  float core = pow(facing, 3.0);
  vec3 col = uColor * (0.14 + 0.78 * l * l) + uColor * rim * 0.5 + uColor * core * 0.2;

  float e = min(min(vB.x, vB.y), vB.z);
  float edge = 1.0 - smoothstep(0.0, fwidth(e) * 1.5, e);
  col += (uColor * 0.85 + 0.1) * edge * uEdge;

  if (uStipple > 0.01) {
    vec2 g = gl_FragCoord.xy / (uPixel * 1.7);
    float dots = smoothstep(0.36, 0.26, length(fract(g) - 0.5));
    col = mix(col, uColor * mix(0.14, 1.15, dots), uStipple);
  }
  gl_FragColor = vec4(col * uGain, 1.0);
}
`

export const BILLBOARD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

// Soft glow around a node.
export const HALO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 2.6) * uAlpha;
  gl_FragColor = vec4(uColor * a, a);
}
`

// Ring that marks the selected, hovered or eligible node. With uCross it
// becomes a target mark (ring plus four ticks) for the node a change started at.
export const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uTime;
uniform float uDash;
uniform float uCross;
varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5;
  float d = length(c) * 2.0;
  float ang = atan(c.y, c.x) / 6.2831853 + 0.5;
  float rr = mix(0.92, 0.72, uCross);
  float band = smoothstep(0.045, 0.0, abs(d - rr));
  float dash = uDash > 0.5 ? step(0.28, fract(ang * uDash + uTime * 0.06)) : 1.0;
  band *= dash;
  if (uCross > 0.5) {
    float arc = abs(fract(ang * 4.0 + 0.5) - 0.5) * 0.25 * 6.2831853 * d;
    band = max(band, smoothstep(0.035, 0.0, arc) * step(rr, d) * step(d, 0.98));
  }
  float a = band * uAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(uColor, a);
}
`

// A column of light standing on the unit a change started at. It climbs from
// the floor, holds for a moment and fades.
export const BEACON_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAge;
varying vec2 vUv;
void main() {
  float x = abs(vUv.x - 0.5) * 2.0;
  float core = exp(-x * x * 70.0) * 0.85 + exp(-x * x * 8.0) * 0.22;
  float env = smoothstep(0.0, 0.2, uAge) * exp(-uAge * 1.25) * (1.0 - smoothstep(2.6, 3.5, uAge));
  // Clamped: at the strip's edges the interpolated coordinate can stray just outside 0-1,
  // and a negative base would poison the bloom pass.
  float v = clamp(vUv.y, 0.0, 1.0);
  float height = smoothstep(0.0, 0.04, v) * pow(1.0 - v, 1.25);
  float climb = smoothstep(0.0, 0.3, uAge * 2.4 - v + 0.3);
  float a = core * env * climb * height;
  gl_FragColor = vec4(uColor * a * 1.5, a);
}
`

export const EDGE_VERT = /* glsl */ `
uniform float uSwell;      // extra thickness, for a connection on the path in focus
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * uSwell, 1.0);
}
`

// A connection: dashes drift from source to target, and a pulse can run along it.
export const EDGE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uTime;
uniform float uDash;
uniform float uFlow;
uniform float uPulse;      // 0-1 position of the pulse head, <0 when none
uniform float uPulseGain;  // 1 for the first run, lower for the repeats
uniform vec3 uPulseColor;
uniform float uLit;        // 0-1, stays lit after a pulse has passed
uniform float uTrail;      // 0-1, how strongly the direction of travel is drawn
uniform float uDir;        // +1 when the effect ran along the tube, -1 when against it
uniform float uComets;     // how many comets fit along the connection
uniform float uSpeed;      // comet lengths travelled per second
varying vec2 vUv;
void main() {
  float dash = uDash > 0.0 ? smoothstep(0.42, 0.58, fract(vUv.x * uDash - uTime * uFlow)) : 1.0;
  vec3 col = mix(uColor, uPulseColor, uLit);
  float a = uAlpha * mix(0.3, 1.0, dash) + uLit * 0.5 * mix(0.55, 1.0, dash);
  if (uPulse >= 0.0) {
    float d = vUv.x - uPulse;
    float head = exp(-d * d * 700.0);
    float tail = d < 0.0 ? exp(d * 7.0) * 0.55 : 0.0;
    float p = clamp(head + tail, 0.0, 1.0) * uPulseGain;
    // The pulse is the fast one-off burst: whiter and hotter than the steady comets.
    col = mix(col, mix(uPulseColor, vec3(1.0), 0.45) * 2.6, p);
    a = max(a, p);
  }
  if (uTrail > 0.001) {
    // Comets run the way the effect travelled. Each is a long tail that
    // brightens towards a hot head (bright enough to bloom), and the line
    // between two comets goes dark, so the direction reads from a distance.
    float along = uDir > 0.0 ? vUv.x : 1.0 - vUv.x;
    float saw = fract(along * uComets - uTime * uSpeed);
    float tail = saw * saw * saw;
    float head = smoothstep(0.84, 1.0, saw);
    float glow = clamp(tail * 0.8 + head, 0.0, 1.0);
    // Between comets the line dims but never breaks, so the path stays traceable.
    a = max(a * mix(1.0, 0.4, uTrail), 0.2 * uTrail);
    col = mix(col, uPulseColor * (1.1 + 2.6 * head), glow * uTrail);
    a = max(a, glow * uTrail);
  }
  gl_FragColor = vec4(col, a);
}
`
