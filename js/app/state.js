/**
 * state.js — the single source of truth for the simulation.
 * ---------------------------------------------------------------------------
 * `state` holds only what the user controls. Everything derived — horizon radii,
 * ISCO, disk temperature, Hawking luminosity, the measured shadow — comes out of
 * derive(), which recomputes real physics from the constants in
 * js/core/constants.js. No UI element hard-codes a physics number.
 *
 * Units, stated once so they need not be repeated:
 *   • the renderer and every radius live in geometrized units, M = 1
 *   • mass is stored in solar masses; spin as the dimensionless a* = Jc/GM²
 *   • accretion rate is stored as a fraction of the Eddington rate
 *   • anything the readouts display is converted to SI on the way out
 */

import { M_SUN } from '../core/constants.js';
import {
  horizonRadius, innerHorizonRadius, ergosphereRadius, iscoRadius,
  radiativeEfficiency, photonOrbitRadius, SCHWARZSCHILD_SHADOW_RADIUS,
  staticLapse, frameDraggingOmega, keplerOmega,
} from '../physics/kerr.js';
import { diskSummary, eddingtonAccretionRate } from '../physics/accretion.js';
import { quantumSummary } from '../physics/quantum.js';
import { measureShadow } from '../physics/geodesics.js';

export const state = {
  /* ── the object ─────────────────────────────────────────────────── */
  massSolar: 10,
  spin: 0.6,
  mdotEddington: 1.0, // fraction of the Eddington accretion rate

  /* ── the disk ───────────────────────────────────────────────────── */
  diskInnerMultiple: 1.0, // × ISCO — real thin disks begin at the ISCO
  diskOuter: 44, // M
  diskBrightness: 1.0,
  diskOpacity: 0.85, // optical depth per crossing
  turbulence: 0.65,
  timeScale: 6.0, // M of coordinate time per real second

  /* ── camera ─────────────────────────────────────────────────────── */
  distance: 44, // M
  inclinationDeg: 82, // from the spin axis; 90° is edge-on
  azimuthDeg: 118,
  fov: 40,

  /* ── integrator ─────────────────────────────────────────────────── */
  quality: 'medium',
  maxSteps: 900,
  stepSize: 0.1,
  angleTol: 0.05,
  escapeRadius: 170,

  /* ── image ──────────────────────────────────────────────────────── */
  resolutionScale: 0.75,
  exposure: 1.0,
  bloom: 0.55,
  bloomThreshold: 0.85,
  starBrightness: 1.0,

  /* ── toggles ────────────────────────────────────────────────────── */
  showDisk: true,
  showStars: true,
  lensing: true, // false = straight rays: the flat-spacetime control
  paused: false,
};

/**
 * Named starting points. Masses and spins are published best estimates; the
 * accretion rates are chosen so each object looks the part, and `notes` says out
 * loud where the thin-disk model stops being appropriate.
 */
export const PRESETS = [
  {
    id: 'm87',
    label: 'M87*',
    notes:
      'The first black hole ever imaged, by the Event Horizon Telescope in 2019. Its flow is radiatively inefficient — hot, thin, low-density plasma rather than a standard thin disk — so the disk colour here is indicative, not a prediction.',
    values: { massSolar: 6.5e9, spin: 0.9, mdotEddington: 2e-3, distance: 46, inclinationDeg: 62, diskOuter: 40, exposure: 1.0, timeScale: 4 },
  },
  {
    id: 'sgra',
    label: 'Sgr A*',
    notes:
      "The Milky Way's own 4.3-million-solar-mass hole. Orbit times near its ISCO are minutes, which is why it flickers on minute timescales — fast enough to watch change live.",
    values: { massSolar: 4.3e6, spin: 0.9, mdotEddington: 1e-4, distance: 40, inclinationDeg: 70, diskOuter: 38, exposure: 1.1, timeScale: 8 },
  },
  {
    id: 'cygx1',
    label: 'Cygnus X-1',
    notes:
      'A stellar-mass hole pulling matter from a supergiant companion, radiating near the Eddington limit. Its inner disk reaches millions of kelvin and shines in X-rays; the colour shown is that blackbody mapped into the visible band.',
    values: { massSolar: 21.2, spin: 0.97, mdotEddington: 0.35, distance: 38, inclinationDeg: 79, diskOuter: 42, exposure: 1.0, timeScale: 10 },
  },
  {
    id: 'gargantua',
    label: 'Gargantua',
    notes:
      'The near-extremal hole from Interstellar (a* = 0.998). Kip Thorne consulted on that film, and its famous look — a bright arc over the top plus a thin band across the middle — is exactly what these geodesics produce.',
    values: { massSolar: 1.6e8, spin: 0.998, mdotEddington: 0.08, distance: 34, inclinationDeg: 86, diskOuter: 48, exposure: 1.15, timeScale: 5 },
  },
  {
    id: 'stellar',
    label: 'Quiescent 10 M☉',
    notes:
      'A plain stellar-mass hole at moderate spin — the textbook case for watching the shadow, photon ring and ISCO move as you change a*.',
    values: { massSolar: 10, spin: 0.5, mdotEddington: 0.05, distance: 40, inclinationDeg: 78, diskOuter: 44, exposure: 1.2, timeScale: 7 },
  },
  {
    id: 'micro',
    label: 'Primordial 10¹² kg',
    notes:
      'A hypothetical primordial hole with the mass of a small asteroid. Its Hawking temperature is ~10¹¹ K: it would blaze in gamma rays and outlive the present universe only a few hundredfold. No disk — nothing could orbit it.',
    values: { massSolar: 1e12 / M_SUN, spin: 0.0, mdotEddington: 0, distance: 60, inclinationDeg: 75, diskOuter: 44, exposure: 1.0, timeScale: 0 },
  },
];

/** Integration-quality presets for the "quality" segmented control. */
export const QUALITY_LEVELS = {
  low: { maxSteps: 420, stepSize: 0.18, angleTol: 0.09, resolutionScale: 0.55 },
  medium: { maxSteps: 900, stepSize: 0.1, angleTol: 0.05, resolutionScale: 0.75 },
  high: { maxSteps: 1600, stepSize: 0.06, angleTol: 0.03, resolutionScale: 1.0 },
  ultra: { maxSteps: 2400, stepSize: 0.04, angleTol: 0.02, resolutionScale: 1.3 },
};

/**
 * Apply a preset in place.
 * @param {object} target state object to mutate
 * @param {string} id preset id
 * @returns {object|null} the preset that was applied
 */
export function applyPreset(target, id) {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) return null;
  Object.assign(target, preset.values);
  return preset;
}

/**
 * Recompute every derived quantity from `state`.
 *
 * Called when a control changes, never per frame: it evaluates closed-form
 * expressions and, optionally, one numerical shadow measurement.
 *
 * @param {object} s the state
 * @param {object} [options] { cameraPosition, measureShadow }
 */
export function derive(s, options = {}) {
  const massKg = s.massSolar * M_SUN;
  const a = s.spin;

  const rHorizon = horizonRadius(a);
  const rIsco = iscoRadius(a);
  const diskInner = Math.max(rIsco * s.diskInnerMultiple, rHorizon * 1.05);
  const mdot = (s.mdotEddington * eddingtonAccretionRate(massKg, a)) || 0;

  const geometry = {
    rHorizon,
    rInnerHorizon: innerHorizonRadius(a),
    rErgosphereEquator: ergosphereRadius(a, Math.PI / 2),
    rErgospherePole: ergosphereRadius(a, 0),
    rIsco,
    rPhotonPrograde: photonOrbitRadius(a, true),
    rPhotonRetrograde: photonOrbitRadius(a, false),
    shadowReference: SCHWARZSCHILD_SHADOW_RADIUS,
    efficiency: radiativeEfficiency(a),
    // Two classic Kerr oddities worth putting on screen: how much slower a clock
    // runs hovering near the hole, and how fast spacetime itself is dragged there.
    lapseAtIsco: staticLapse(rIsco, Math.PI / 2, a),
    lapseAt3Horizon: staticLapse(3 * rHorizon, Math.PI / 2, a),
    frameDraggingAtIsco: frameDraggingOmega(rIsco, Math.PI / 2, a),
    omegaAtIsco: keplerOmega(rIsco, a),
  };

  const result = {
    massKg,
    a,
    mdot,
    diskInner,
    diskOuter: s.diskOuter,
    geometry,
    disk: diskSummary(massKg, a, mdot),
    quantum: quantumSummary(massKg, a),
    shadow: null,
  };

  /*
   * Measuring the shadow means bisecting capture/escape boundaries with the very
   * same integrator that draws the frame, so the number on screen is earned rather
   * than quoted. That costs a few thousand ray traces, so it is opt-in and only
   * run once the camera and spin have settled.
   */
  if (options.measureShadow && options.cameraPosition) {
    result.shadow = measureShadow(options.cameraPosition, a);
  }

  return result;
}

