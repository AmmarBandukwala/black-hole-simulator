/**
 * postfx.glsl.js — the small post stack that turns raw radiance into a picture.
 * ---------------------------------------------------------------------------
 * The geodesic pass writes linear HDR. Three cheap passes finish the job:
 *
 *   bright  — keep only what is above the bloom threshold (the inner disk and the
 *             photon ring, typically thousands of times brighter than the sky)
 *   blur    — separable Gaussian at quarter and eighth resolution
 *   combine — add the glow back, tone-map with ACES filmic, gamma-encode to sRGB
 *
 * ACES is the standard filmic curve used by every modern renderer; it rolls off
 * highlights smoothly instead of clipping them, which matters here because the
 * disk spans five or six orders of magnitude in brightness.
 */

/** Shared fullscreen-triangle vertex stage. */
export const QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Bright-pass: subtract the threshold softly so edges do not pop. */
export const BRIGHT_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSource;
uniform float uThreshold;
uniform float uKnee;

void main() {
  vec3 c = texture2D(tSource, vUv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Soft knee avoids the hard outline a plain threshold produces.
  float knee = max(uKnee, 1e-4);
  float soft = clamp(lum - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee);
  float weight = max(soft, lum - uThreshold) / max(lum, 1e-5);
  gl_FragColor = vec4(c * weight, 1.0);
}
`;

/**
 * Separable Gaussian. `uDirection` is (texel, 0) or (0, texel); nine taps with
 * binomial weights approximate a wide σ at a fraction of the cost.
 */
export const BLUR_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSource;
uniform vec2 uDirection;

void main() {
  vec2 o = uDirection;
  vec3 sum = texture2D(tSource, vUv).rgb * 0.227027;
  sum += (texture2D(tSource, vUv + o * 1.3846).rgb + texture2D(tSource, vUv - o * 1.3846).rgb) * 0.316216;
  sum += (texture2D(tSource, vUv + o * 3.2308).rgb + texture2D(tSource, vUv - o * 3.2308).rgb) * 0.070270;
  gl_FragColor = vec4(sum, 1.0);
}
`;

/**
 * Final composite: bloom add, ACES tone map, sRGB encode, gentle vignette and a
 * touch of ordered dithering to keep the dark sky from banding.
 */
export const COMPOSITE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloomStrength;
uniform float uVignette;
uniform float uSaturation;

/**
 * ACES filmic approximation (Narkowicz 2015) — the RRT+ODT fit used across the
 * games/film industry. Handles the enormous dynamic range of a relativistic disk
 * without clipping the photon ring to pure white.
 */
vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec3 scene = texture2D(tScene, vUv).rgb;
  vec3 bloom = texture2D(tBloom, vUv).rgb;

  vec3 colour = scene + bloom * uBloomStrength;

  // Slight desaturation of the very brightest cores: real sensors and eyes both
  // lose hue at extreme brightness.
  float lum = dot(colour, vec3(0.2126, 0.7152, 0.0722));
  colour = mix(vec3(lum), colour, uSaturation);

  colour = acesFilm(colour);
  colour = linearToSrgb(colour);

  // Vignette, and a subtle cool tint in the corners.
  vec2 p = vUv - 0.5;
  float v = 1.0 - dot(p, p) * uVignette;
  colour *= max(v, 0.0);
  colour = mix(colour, colour * vec3(0.94, 0.97, 1.06), 1.0 - v);

  // Subtle ordered dither (±1/255) to stop the near-black sky from banding.
  float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(colour + (d - 0.5) / 255.0, 1.0);
}
`;
