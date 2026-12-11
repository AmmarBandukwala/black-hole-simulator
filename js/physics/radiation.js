/**
 * radiation.js — from temperature to a colour on your screen.
 * ---------------------------------------------------------------------------
 * Most black-hole visualisations fake the disk colour with an orange-to-white
 * gradient. Here we do it properly, which is genuinely quantum mechanics:
 *
 *   1. Planck's law gives the spectral radiance of a blackbody,
 *          B_λ(T) = 2hc²/λ⁵ · 1/(e^{hc/λk_BT} − 1)
 *      — the occupation number of a thermal Bose field.
 *   2. The CIE 1931 colour-matching functions x̄, ȳ, z̄ turn that spectrum into
 *      tristimulus values X, Y, Z by integration across the visible band.
 *   3. The sRGB matrix turns XYZ into linear display primaries.
 *
 * The result is a lookup table from temperature to colour that the fragment shader
 * samples, so a 3000 K region really is orange-red and a 30000 K region really is
 * blue-white — including the violet tilt that hand-tuned gradients always miss.
 *
 * The table stores chromaticity normalised so the strongest channel is 1; the
 * shader multiplies it by the physical (redshifted) Stefan–Boltzmann flux, keeping
 * colour and brightness independent and separately adjustable.
 */

import { C1_RAD, C2_RAD } from '../core/constants.js';
import { CIE_1931_2DEG, CIE_START_NM, CIE_STEP_NM } from './cie1931.js';

/** Visible band sampled, in nanometres. */
const LAMBDA_MIN = 360;
const LAMBDA_MAX = 830;
const LAMBDA_STEP = 1; // nm — the CMF table is at 5 nm and interpolated linearly

/**
 * Planck spectral radiance B_λ(T) in W·sr⁻¹·m⁻³, taking the wavelength in
 * nanometres. Written with the radiation constants c₁ = 2πhc² and c₂ = hc/k_B so
 * the exponent stays well-conditioned across the visible band.
 */
export function planckSpectralRadiance(lambdaNm, kelvin) {
  const lambda = lambdaNm * 1e-9; // m
  const exponent = C2_RAD / (lambda * kelvin);
  if (exponent > 700) return 0; // e^700 would overflow; the true value is ~0 anyway
  // expm1 keeps accuracy on the long-wavelength (Rayleigh–Jeans) tail.
  return C1_RAD / lambda ** 5 / Math.expm1(exponent);
}

/**
 * CIE 1931 2° colour-matching functions at a wavelength in nm, linearly
 * interpolated from the standard 5 nm tabulation in cie1931.js.
 *
 * (An analytic three-Gaussian fit was tried first and drifted up to Δx = 0.08 on
 * the Planckian locus — visibly too orange. The measured table is the honest
 * answer, and it is only 95 rows.)
 *
 * @returns {number[]} [xBar, yBar, zBar]
 */
export function cieColorMatching(lambdaNm) {
  const t = (lambdaNm - CIE_START_NM) / CIE_STEP_NM;
  if (t < 0 || t > CIE_1931_2DEG.length - 1) return [0, 0, 0];
  const i = Math.floor(t);
  const j = Math.min(i + 1, CIE_1931_2DEG.length - 1);
  const f = t - i;
  const a = CIE_1931_2DEG[i];
  const b = CIE_1931_2DEG[j];
  return [
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
  ];
}


/**
 * Integrate a blackbody spectrum against the CIE colour-matching functions.
 * @returns {{X:number,Y:number,Z:number,x:number,y:number}} tristimulus values and
 *          chromaticity coordinates for a blackbody at `kelvin`.
 */
export function blackbodyTristimulus(kelvin) {
  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let lambda = LAMBDA_MIN; lambda <= LAMBDA_MAX; lambda += LAMBDA_STEP) {
    const b = planckSpectralRadiance(lambda, kelvin);
    const [xb, yb, zb] = cieColorMatching(lambda);
    X += b * xb;
    Y += b * yb;
    Z += b * zb;
  }
  const sum = X + Y + Z || 1;
  return { X, Y, Z, x: X / sum, y: Y / sum };
}

/**
 * CIE XYZ (D65) → linear sRGB. Out-of-gamut values are left signed here; callers
 * normalise by the peak channel before clipping.
 */
export function xyzToLinearSrgb(X, Y, Z) {
  return [
    3.2406 * X - 1.5372 * Y - 0.4986 * Z,
    -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
    0.0557 * X - 0.204 * Y + 1.057 * Z,
  ];
}

/**
 * Normalised display colour of a blackbody: hue only, brightest channel = 1.
 * The shader supplies the magnitude separately from the Stefan–Boltzmann law.
 * @returns {number[]} [r,g,b] in [0,1], linear (not gamma-encoded)
 */
export function blackbodyColor(kelvin) {
  if (!(kelvin > 0)) return [0, 0, 0];
  const { X, Y, Z } = blackbodyTristimulus(kelvin);
  const rgb = xyzToLinearSrgb(X, Y, Z).map((v) => Math.max(0, v));
  const peak = Math.max(rgb[0], rgb[1], rgb[2]) || 1;
  return [rgb[0] / peak, rgb[1] / peak, rgb[2] / peak];
}

/** Temperature range covered by the lookup table, in kelvin. */
export const LUT_MIN_TEMP = 600;
export const LUT_MAX_TEMP = 400000;

/**
 * Build a 1-D lookup table of blackbody colours, log-spaced in temperature so the
 * shader (which indexes it with log2 T) gets uniform relative precision from a
 * cool outer disk to an X-ray-bright inner one.
 *
 * @param {number} [size=256]
 * @returns {{data: Float32Array, size:number, minTemp:number, maxTemp:number,
 *            logMin:number, logMax:number}}
 *          RGBA float data ready for a THREE.DataTexture, plus the mapping needed
 *          to turn a temperature into a texture coordinate.
 */
export function buildBlackbodyLut(size = 256) {
  const data = new Float32Array(size * 4);
  const logMin = Math.log2(LUT_MIN_TEMP);
  const logMax = Math.log2(LUT_MAX_TEMP);

  for (let i = 0; i < size; i++) {
    const t = 2 ** (logMin + (i / (size - 1)) * (logMax - logMin));
    const [r, g, b] = blackbodyColor(t);
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 1;
  }
  return { data, size, minTemp: LUT_MIN_TEMP, maxTemp: LUT_MAX_TEMP, logMin, logMax };
}

/**
 * Texture coordinate (0..1) for a temperature, matching the log2 spacing of
 * buildBlackbodyLut. The shader computes the same expression in GLSL — keep the two
 * in sync.
 */
export function tempToUv(kelvin, lut) {
  const t = Math.min(Math.max(kelvin, lut.minTemp), lut.maxTemp);
  return (Math.log2(t) - lut.logMin) / (lut.logMax - lut.logMin);
}

/**
 * Fraction of a blackbody's emitted power that falls in the visible band.
 * A satisfying quantum-statistical number to display: a 3000 K surface radiates
 * only ~2% of its energy as light you could actually see.
 *
 * Integrated on a logarithmic wavelength grid from 1 nm to 1 mm, which resolves
 * both the sharp short-wavelength edge and the Rayleigh–Jeans tail.
 */
export function visibleFraction(kelvin) {
  const lambdaMin = 1; // nm
  const lambdaMax = 1e6; // nm (1 mm)
  const steps = 4000;
  const ratio = (lambdaMax / lambdaMin) ** (1 / steps);

  let visible = 0;
  let total = 0;
  let lambda = lambdaMin;
  for (let i = 0; i < steps; i++, lambda *= ratio) {
    // dλ weighting: λ ln(ratio) per step, since the grid is geometric.
    const b = planckSpectralRadiance(lambda, kelvin) * lambda;
    total += b;
    if (lambda >= LAMBDA_MIN && lambda <= LAMBDA_MAX) visible += b;
  }
  return total > 0 ? visible / total : 0;
}

