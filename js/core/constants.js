/**
 * constants.js — the numbers the universe runs on.
 * ---------------------------------------------------------------------------
 * SI values from CODATA 2018 (the current international standard) plus a few
 * astronomical conventions. Everything else in `js/physics/` is derived from
 * these, so if a number looks wrong, it is wrong here and nowhere else.
 *
 * A note on units: general relativity is written almost universally in
 * "geometrized" units where G = c = 1. In those units mass, length and time are
 * all the same quantity, and a black hole is fully described by just two
 * numbers:
 *      M  — its mass, expressed as a length  (GM/c²)
 *      a  — its spin, expressed as a length  (Jc/M²), usually given as a* = a/M
 * The renderer works entirely in units of M, so the horizon of a
 * non-spinning hole always sits at r = 2 and the photon sphere at r = 3,
 * regardless of how heavy the hole actually is. `kerr.js` does the geometry,
 * `state.js` converts back to SI for the human-readable readouts.
 */

/** Speed of light in vacuum (exact, by definition of the metre). */
export const C = 299792458; // m/s

/** Newtonian gravitational constant (CODATA 2018). */
export const G = 6.6743e-11; // m³ kg⁻¹ s⁻²

/** Reduced Planck constant ħ (exact since the 2019 SI redefinition). */
export const HBAR = 1.054571817e-34; // J·s

/** Planck constant h = 2πħ (exact). */
export const PLANCK = 6.62607015e-34; // J·s

/** Boltzmann constant (exact). */
export const K_B = 1.380649e-23; // J/K

/** Stefan–Boltzmann constant σ, from σ = 2π⁵k_B⁴ / (15 h³ c²). */
export const SIGMA_SB = 5.670374419e-8; // W m⁻² K⁻⁴

/** First radiation constant c₁ = 2πhc², used by Planck's law. */
export const C1_RAD = 3.741771852e-16; // W·m²

/** Second radiation constant c₂ = hc/k_B, used by Wien's displacement law. */
export const C2_RAD = 1.438776877e-2; // m·K

/** Solar gravitational radius GM☉/c² — the "mass" of the Sun as a length. */
export const M_SUN = 1.98847e30; // kg (IAU 2015 nominal solar mass)

/** Planck length √(ħG/c³). */
export const PLANCK_LENGTH = 1.616255e-35; // m

/** Planck time √(ħG/c⁵). */
export const PLANCK_TIME = 5.391247e-44; // s

/** Planck mass √(ħc/G). */
export const PLANCK_MASS = 2.176434e-8; // kg

/** Electron rest mass — the lightest charged particle, which sets the point at
 *  which a black hole stops radiating particles other than photons/gravitons. */
export const M_ELECTRON = 9.1093837e-31; // kg

/** One Julian year in seconds; used to express absurdly long evaporation times. */
export const YEAR = 3.15576e7; // s

/** Astronomical unit (mean Earth–Sun distance). */
export const AU = 1.495978707e11; // m

/** Parsec. */
export const PARSEC = 3.085677581e16; // m

/** Thomson scattering cross-section — sets electron-scattering opacity in the disk. */
export const SIGMA_T = 6.6524587e-29; // m²

/** Proton mass. */
export const M_PROTON = 1.6726219e-27; // kg

/** Stefan–Boltzmann-derived helper: the gravitational radius of one solar mass,
 *  GM☉/c² ≈ 1477 m. Half the Schwarzschild radius of the Sun. */
export const R_SUN_GRAV = G * M_SUN / (C * C); // m

/** Schwarzschild radius of one solar mass: 2GM☉/c² ≈ 2953 m. */
export const R_SUN_SCHWARZSCHILD = 2 * G * M_SUN / (C * C); // m
