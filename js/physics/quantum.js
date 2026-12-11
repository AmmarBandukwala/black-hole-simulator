/**
 * quantum.js — black holes as quantum objects.
 * ---------------------------------------------------------------------------
 * A classical black hole is perfectly black. Combine quantum field theory with a
 * curved background near an event horizon and that changes: the vacuum seen by an
 * observer hovering outside the horizon is a thermal state. Hawking's 1974 result
 * is that a black hole emits as a blackbody at
 *
 *      T_H = ℏ c³ / (8π G M k_B)          (≈ 6.2e-8 K per solar mass)
 *
 * which is where the three pillars of physics visibly meet: ℏ (quanta), c
 * (relativity) and G (gravity), with k_B turning it into a temperature. Note ℏ in
 * the numerator: a heavier hole is *colder*, so black holes have negative heat
 * capacity — the odd thermodynamic property that makes them behave unlike anything
 * else in the universe.
 *
 * Also here: Bekenstein–Hawking entropy (horizon area in Planck units), the
 * evaporation lifetime, surface gravity, and the Unruh effect — the equivalent
 * statement that an accelerating detector sees empty space as warm.
 */

import { G, C, HBAR, K_B, PLANCK_LENGTH, PLANCK_MASS, M_SUN, YEAR } from '../core/constants.js';
import { horizonRadius, innerHorizonRadius } from './kerr.js';

/**
 * Hawking temperature in kelvin. Written through the surface gravity,
 *      T_H = ℏκ / (2π c k_B)
 * rather than the familiar ℏc³/8πGMk_B, because that form is Schwarzschild-only:
 * it silently ignores spin. This one reduces to it at a* = 0 (6.17e-8 K per solar
 * mass) and correctly falls to zero as the hole approaches extremality — a fast
 * Kerr hole is colder than a static one of the same mass.
 *
 * Note ℏ in the numerator: a heavier hole is *colder*, so black holes have negative
 * heat capacity and behave unlike anything else in the universe.
 *
 * @param {number} massKg black hole mass in kg
 * @param {number} [a=0] dimensionless spin a*
 */
export function hawkingTemperature(massKg, a = 0) {
  return (HBAR * surfaceGravity(massKg, a)) / (2 * Math.PI * C * K_B);
}

/**
 * Power radiated, using the standard massless-species greybody result for a
 * *non-rotating* hole,
 *      P = ℏc⁶ / (15360π G² M²)
 * A spinning hole radiates less (the greybody factors suppress low frequencies),
 * and a real hole today also absorbs the cosmic microwave background, which for
 * anything heavier than ~4.5e22 kg wins outright — so astrophysical black holes
 * are growing, not evaporating.
 */
export function hawkingLuminosity(massKg) {
  return (HBAR * C ** 6) / (15360 * Math.PI * G * G * massKg * massKg);
}

/**
 * Time until complete evaporation (massless species only, nothing falling in):
 *      τ = 5120π G² M³ / (ℏ c⁴)
 * It scales as M³, so twice the mass is eight times the lifetime: ~2.1e67 years
 * for a solar-mass hole, but only ~8e11 years for a hypothetical 10¹² kg one.
 * (Dimensional check: G²M³/(ℏc⁴) is the only combination that yields seconds.)
 */
export function evaporationTime(massKg) {
  return (5120 * Math.PI * G * G * massKg ** 3) / (HBAR * C ** 4);
}

/**
 * Horizon area of a Kerr black hole, A = 4π(r₊² + a²) with lengths in metres.
 * For a = 0 this reduces to 16πG²M²/c⁴.
 * @param {number} massKg
 * @param {number} a dimensionless spin a*
 */
export function horizonArea(massKg, a = 0) {
  const rg = (G * massKg) / (C * C);
  const rPlus = horizonRadius(a) * rg;
  const aLen = a * rg;
  return 4 * Math.PI * (rPlus * rPlus + aLen * aLen);
}

/**
 * Bekenstein–Hawking entropy: a quarter of the horizon area measured in Planck
 * areas,
 *      S = k_B c³ A / (4 G ℏ)
 * This is the result that seeded holography — the information content of whatever
 * fell in is bounded by an area, not a volume. A solar-mass hole carries ~1e77 k_B,
 * some twenty orders of magnitude more than the Sun's own thermal entropy.
 */
export function hawkingEntropy(massKg, a = 0) {
  return (K_B * C ** 3 * horizonArea(massKg, a)) / (4 * G * HBAR);
}

/**
 * Surface gravity κ: the gravitational acceleration of the horizon, redshifted to
 * infinity and expressed in SI. In geometrized form
 *      κ = (r₊ − r₋) / [2(r₊² + a²)],
 * which becomes m/s² after multiplying by c². For a = 0 this is c⁴/(4GM), and it
 * makes T_H = ℏκ/(2πk_Bc) look exactly like the Unruh temperature — because that
 * is exactly what it is.
 */
export function surfaceGravity(massKg, a = 0) {
  const rg = (G * massKg) / (C * C);
  const rPlus = horizonRadius(a) * rg;
  const rMinus = innerHorizonRadius(a) * rg;
  const aLen = a * rg;
  return (C * C * (rPlus - rMinus)) / (2 * (rPlus * rPlus + aLen * aLen));
}

/**
 * Unruh temperature: an observer with proper acceleration α sees the Minkowski
 * vacuum as a thermal bath at
 *      T_U = ℏα / (2π c k_B)
 * Hovering just above a horizon needs enormous acceleration, which is the physical
 * intuition behind Hawking radiation — and why the two formulas are the same law.
 * @param {number} acceleration proper acceleration in m/s²
 */
export function unruhTemperature(acceleration) {
  return (HBAR * acceleration) / (2 * Math.PI * C * K_B);
}

/**
 * Inverse of the Hawking law: the mass whose temperature equals `kelvin`. The
 * 2.725 K version is the crossover where a hole stops absorbing the cosmic
 * microwave background faster than it radiates, i.e. starts shrinking: about
 * 4.5e22 kg, roughly the mass of the Moon.
 */
export function massForTemperature(kelvin) {
  return (HBAR * C ** 3) / (8 * Math.PI * G * kelvin * K_B);
}

/**
 * Peak photon energy of the Hawking spectrum in eV. For astrophysical holes this
 * is ~1e-11 eV — undetectably soft. Only near-Planck-mass primordial holes would
 * emit anything a detector could register.
 */
export function hawkingPeakEnergyEv(massKg, a = 0) {
  return (K_B * hawkingTemperature(massKg, a)) / 1.602176634e-19;
}

/**
 * How many times hotter the accretion disk is than the hole's own Hawking
 * radiation — routinely 10¹⁰ to 10¹⁵. Putting the two side by side is the honest
 * way to explain why nobody will ever photograph Hawking radiation from an
 * astrophysical black hole.
 */
export function hawkingVsDisk(diskTemperatureKelvin, massKg) {
  const th = hawkingTemperature(massKg);
  return th > 0 ? diskTemperatureKelvin / th : Infinity;
}

/**
 * Consolidated quantum summary for the readout panel.
 * @param {number} massKg
 * @param {number} a dimensionless spin
 */
export function quantumSummary(massKg, a = 0) {
  const tH = hawkingTemperature(massKg, a);
  return {
    temperature: tH,
    luminosity: hawkingLuminosity(massKg),
    lifetime: evaporationTime(massKg),
    lifetimeInYears: evaporationTime(massKg) / YEAR,
    entropy: hawkingEntropy(massKg, a),
    entropyInBoltzmann: hawkingEntropy(massKg, a) / K_B,
    area: horizonArea(massKg, a),
    surfaceGravity: surfaceGravity(massKg, a),
    peakEnergyEv: hawkingPeakEnergyEv(massKg),
    planMassMultiples: massKg / PLANCK_MASS,
    cmbEquilibriumMass: massForTemperature(2.72548),
  };
}

/** Planck area ℓ_P² — the unit horizon entropy is counted in. */
export const PLANCK_AREA = PLANCK_LENGTH * PLANCK_LENGTH;
