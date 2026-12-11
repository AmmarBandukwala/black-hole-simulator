/**
 * accretion.js — what an accretion disk is, and how hot it is.
 * ---------------------------------------------------------------------------
 * Matter falling into a black hole cannot fall straight in: it carries angular
 * momentum, so it spirals into a thin, differentially rotating disk. Viscosity
 * (really magnetorotational turbulence) carries angular momentum outward and
 * energy inward, and the released gravitational energy radiates from the surface.
 *
 * The steady-state solution (Shakura & Sunyaev 1973; Novikov & Thorne 1973) gives
 * the flux emitted per unit area at radius r:
 *
 *      F(r) = 3GMṀ / (8π r³) · [1 − √(r_in/r)]
 *
 * with r_in the innermost stable circular orbit: the bracket says no work is done
 * inside the ISCO, so the disk's last orbit is also its last bright one. Setting
 * F = σT⁴ — the statement that an optically thick medium radiates as a blackbody,
 * which is quantum statistics — gives the temperature profile that colours the
 * rendered disk.
 *
 * Everything here is SI. The renderer works in units of M and is handed a
 * temperature normalisation instead of absolute numbers.
 */

import { G, C, SIGMA_SB, M_SUN, K_B, C2_RAD, SIGMA_T, M_PROTON } from '../core/constants.js';
import { iscoRadius, radiativeEfficiency, keplerOmega, specificEnergy } from './kerr.js';

/**
 * Eddington luminosity: the brightness at which outward Thomson-scattering
 * pressure on free electrons exactly balances gravity on electron+proton plasma.
 * Radiating much above this blows the inner disk apart, so it is the natural
 * yardstick for accretion rate.
 *      L_Edd = 4π G M m_p c / σ_T ≈ 1.26e31 (M/M☉) W
 */
export function eddingtonLuminosity(massKg) {
  return (4 * Math.PI * G * massKg * M_PROTON * C) / SIGMA_T;
}

/** Accretion rate that would yield the Eddington luminosity: Ṁ_Edd = L_Edd/(ηc²). */
export function eddingtonAccretionRate(massKg, a) {
  const eta = Math.max(1e-3, radiativeEfficiency(a));
  return eddingtonLuminosity(massKg) / (eta * C * C);
}

/** Luminosity of a thin disk: L = η Ṁ c². */
export function diskLuminosity(massKg, mdotKgPerS, a) {
  return radiativeEfficiency(a) * mdotKgPerS * C * C;
}

/** Eddington ratio λ = L/L_Edd — the quantity astronomers actually quote. */
export function eddingtonRatio(massKg, mdotKgPerS, a) {
  return diskLuminosity(massKg, mdotKgPerS, a) / eddingtonLuminosity(massKg);
}

/**
 * Effective temperature of the Novikov–Thorne disk at geometrized radius r
 * (measured in units of M), in kelvin.
 *
 * @param {number} r              radius in units of M
 * @param {object} params         { massKg, a, mdot } with mdot in kg/s
 * @returns {number} temperature in K; 0 inside the ISCO where the model ends
 */
export function diskTemperature(r, { massKg, a, mdot }) {
  const rIn = iscoRadius(a);
  if (r < rIn) return 0;

  const rg = (G * massKg) / (C * C); // gravitational radius GM/c², in metres
  const rMetres = r * rg;

  const flux =
    ((3 * G * massKg * mdot) / (8 * Math.PI * rMetres ** 3)) * (1 - Math.sqrt(rIn / r));

  return flux > 0 ? (flux / SIGMA_SB) ** 0.25 : 0;
}

/**
 * Radius (in units of M) where the temperature peaks. Differentiating the profile
 * gives r_peak = (49/36)·r_in ≈ 1.36 r_in: always just outside the ISCO.
 */
export function peakTemperatureRadius(a) {
  return (49 / 36) * iscoRadius(a);
}

/** Peak effective temperature, in kelvin. */
export function peakTemperature(params) {
  return diskTemperature(peakTemperatureRadius(params.a), params);
}

/**
 * Wien's displacement law: the peak wavelength of blackbody emission,
 * λ_max = hc/(4.965 k_B T) = 2.898e-3/T m. For a stellar-mass hole radiating near
 * the Eddington limit this lands in the X-ray band — which is precisely why
 * black-hole X-ray binaries are X-ray binaries.
 */
export function wienPeakWavelength(kelvin) {
  return kelvin > 0 ? C2_RAD / (4.965114231744276 * kelvin) : Infinity;
}

/** Characteristic photon energy k_B T in electronvolts. */
export function thermalEnergyEv(kelvin) {
  return (K_B * kelvin) / 1.602176634e-19;
}

/**
 * Orbital period at radius r as measured by a distant clock, in seconds.
 * Kepler's law with the spin correction Ω = c³/[GM(r^{3/2} + a)]. At the ISCO of a
 * stellar-mass hole this is a few milliseconds — the fastest coherent clock in
 * nature, and the reason X-ray timing can map the inner disk.
 */
export function orbitalPeriodSeconds(r, { massKg, a }) {
  const rg = (G * massKg) / (C * C);
  const omegaPerSecond = C / (rg * (Math.pow(r, 1.5) + a));
  return (2 * Math.PI) / omegaPerSecond;
}

/**
 * One consolidated summary of the disk, so the readout panel and the renderer ask
 * for a single object instead of recomputing the same physics in three places.
 */
export function diskSummary(massKg, a, mdot) {
  const rIn = iscoRadius(a);
  const rPeak = peakTemperatureRadius(a);
  const tPeak = peakTemperature({ massKg, a, mdot });
  const eta = radiativeEfficiency(a);
  const luminosity = eta * mdot * C * C;
  const ledd = eddingtonLuminosity(massKg);
  return {
    rIn,
    rPeak,
    tPeak,
    eta,
    luminosity,
    eddingtonLuminosity: ledd,
    eddingtonRatio: luminosity / ledd,
    eddingtonRate: eddingtonAccretionRate(massKg, a),
    wienPeak: wienPeakWavelength(tPeak),
    peakEnergyEv: thermalEnergyEv(tPeak),
    periodAtIn: orbitalPeriodSeconds(rIn, { massKg, a }),
    specificEnergyAtIn: specificEnergy(rIn, a),
    omegaAtIn: keplerOmega(rIn, a),
  };
}

/** Solar masses from kilograms — keeps call sites readable. */
export function solarMasses(kg) {
  return kg / M_SUN;
}

