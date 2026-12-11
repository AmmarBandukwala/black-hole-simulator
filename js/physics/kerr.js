/**
 * kerr.js — the geometry of a rotating (Kerr) black hole.
 * ---------------------------------------------------------------------------
 * Einstein's field equations have an exact vacuum solution for any uncharged,
 * rotating mass: the Kerr metric. Written in Boyer–Lindquist coordinates (the
 * "spherical-ish" coordinates that diagonalise it), with G = c = 1 and the black
 * hole mass M = 1, the line element is
 *
 *   ds² = −(1 − 2r/Σ) dt² − (4ar sin²θ/Σ) dt dφ
 *         + (Σ/Δ) dr² + Σ dθ² + (A sin²θ/Σ) dφ²
 *
 *   Σ = r² + a²cos²θ        "reduced" radius squared
 *   Δ = r² − 2r + a²        vanishes at the horizons
 *   A = (r²+a²)² − Δa²sin²θ
 *
 * a is the spin per unit mass (a = J/M); the UI exposes the dimensionless
 * a* = a/M ∈ [0, 1). Setting a = 0 collapses everything to Schwarzschild, which
 * is the sanity check the unit tests run: horizon 2, photon sphere 3, ISCO 6.
 *
 * CONVENTION: the spin axis is the +Y axis of the render world, so θ is measured
 * from +Y (cosθ = y/r) and φ is the azimuth in the equatorial x–z plane.
 */

import { clamp } from '../core/mathUtils.js';

/** Σ = r² + a²cos²θ — the "reduced" radius squared that replaces r² in Kerr. */
export function sigma(r, cosTheta, a) {
  return r * r + a * a * cosTheta * cosTheta;
}

/** Δ = r² − 2r + a² — zero at the horizons, negative between them. */
export function delta(r, a) {
  return r * r - 2 * r + a * a;
}

/** A = (r²+a²)² − Δa²sin²θ — appears in g_φφ and in the frame-dragging rate. */
export function aFactor(r, sinTheta, a) {
  const r2 = r * r;
  const d = r2 - 2 * r + a * a;
  const r2a2 = r2 + a * a;
  return r2a2 * r2a2 - d * a * a * sinTheta * sinTheta;
}

/**
 * Covariant metric components g_μν at (r, θ), signature −+++.
 * The off-diagonal g_tφ is the frame-dragging cross term — it vanishes when a = 0.
 */
export function metric(r, theta, a) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const s2 = s * s;
  const sig = r * r + a * a * c * c;
  const d = r * r - 2 * r + a * a;
  return {
    g_tt: -(1 - (2 * r) / sig),
    g_tphi: (-2 * a * r * s2) / sig,
    g_phiphi: (r * r + a * a + (2 * a * a * r * s2) / sig) * s2,
    g_rr: sig / d,
    g_thetatheta: sig,
    sigma: sig,
    delta: d,
  };
}

/** Outer (event) horizon r₊ = M + √(M² − a²). Schwarzschild: 2M. Extremal: M. */
export function horizonRadius(a) {
  return 1 + Math.sqrt(Math.max(0, 1 - a * a));
}

/** Inner (Cauchy) horizon r₋ = M − √(M² − a²); an artefact of the maximal extension. */
export function innerHorizonRadius(a) {
  return 1 - Math.sqrt(Math.max(0, 1 - a * a));
}

/**
 * Ergosphere boundary ("static limit"): r = M + √(M² − a²cos²θ).
 * Between it and the horizon no observer can stay at fixed φ — spacetime is
 * dragged faster than light can swim against it. It bulges at the equator and
 * meets the horizon at the poles.
 */
export function ergosphereRadius(a, theta) {
  const c = Math.cos(theta);
  return 1 + Math.sqrt(Math.max(0, 1 - a * a * c * c));
}

/* ─────────────────────────── Orbits ─────────────────────────── */

/**
 * Radius of the innermost stable circular orbit (Bardeen, Press, Teukolsky &
 * Sargent 1972):
 *
 *   Z₁ = 1 + (1−a²)^⅓[(1+a)^⅓ + (1−a)^⅓]
 *   Z₂ = √(3a² + Z₁²)
 *   r_isco = 3 + Z₂ − √[(3−Z₁)(3+Z₁+2Z₂)]      (prograde, a > 0)
 *
 * Inside the ISCO circular orbits are unstable, so a thin accretion disk ends
 * there and matter plunges in nearly radially — that is why the disk's inner
 * edge, not the horizon, sets the hottest part of the spectrum.
 *
 * @param {number} a  signed spin; negative gives the retrograde branch
 */
export function iscoRadius(a) {
  const a2 = clamp(a, -0.999999, 0.999999);
  const z1 = 1 + Math.cbrt(1 - a2 * a2) * (Math.cbrt(1 + a2) + Math.cbrt(1 - a2));
  const z2 = Math.sqrt(3 * a2 * a2 + z1 * z1);
  const root = Math.sqrt(Math.max(0, (3 - z1) * (3 + z1 + 2 * z2)));
  return a >= 0 ? 3 + z2 - root : 3 + z2 + root;
}

/**
 * Specific orbital energy E/m of a circular equatorial orbit (Bardeen et al. 1972):
 *
 *   E = (r^{3/2} − 2r^{1/2} + a) / [ r^{3/4} √(r^{3/2} − 3r^{1/2} + 2a) ]
 *
 * Its value at the ISCO fixes how much rest-mass energy is still locked in the
 * gas when it stops radiating efficiently.
 */
export function specificEnergy(r, a) {
  const sq = Math.sqrt(r);
  const num = r * sq - 2 * sq + a;
  const den = Math.pow(r, 0.75) * Math.sqrt(Math.max(1e-12, r * sq - 3 * sq + 2 * a));
  return num / den;
}

/**
 * Radiative efficiency η = 1 − E_isco: the fraction of rest mass a thin disk can
 * convert into radiation. 5.7% for a static hole, ~32% at a* = 0.998, 42% in the
 * extremal limit — against ~0.7% for hydrogen fusion.
 */
export function radiativeEfficiency(a) {
  return 1 - specificEnergy(iscoRadius(a), a);
}

/**
 * Equatorial circular photon orbit radius. Null circular orbits satisfy
 *      r² − 3r ± 2a√r = 0,
 * whose physical roots have the closed form
 *      r_ph = 2M[1 + cos(⅔ arccos(∓a/M))].
 * Prograde orbits sit closer in (→ M at extremality), retrograde further out
 * (→ 4M). For a = 0 both give 3M: the photon sphere, where light can orbit.
 */
export function photonOrbitRadius(a, prograde = true) {
  const s = prograde ? -1 : 1;
  return 2 * (1 + Math.cos((2 / 3) * Math.acos(clamp(s * a, -1, 1))));
}

/**
 * Apparent radius of the shadow of a non-spinning hole: √27 M ≈ 5.196 M.
 * Light grazing the 3M photon sphere is bent by more than 90°, so the shadow is
 * ~1.73× wider than the photon sphere — "the shadow is bigger than the hole".
 * Kerr shadows are D-shaped and inclination-dependent, so the UI measures the
 * real outline numerically (see geodesics.js → measureShadow).
 */
export const SCHWARZSCHILD_SHADOW_RADIUS = Math.sqrt(27);

/**
 * Keplerian angular velocity dφ/dt of a circular equatorial orbit, measured by a
 * clock at infinity (Bardeen et al. 1972):   Ω = 1/(r^{3/2} + a).
 * Prograde gas orbits *slower* in coordinate terms because frame dragging already
 * carries it around; at the horizon of a near-extremal hole Ω → 1/2 for everything.
 */
export function keplerOmega(r, a) {
  return 1 / (Math.pow(r, 1.5) + a);
}

/**
 * u^t = dt/dτ of a circular equatorial orbit with angular velocity Ω, from the
 * normalisation u·u = −1 with u^μ = u^t(1, 0, 0, Ω):
 *      u^t = [−(g_tt + 2Ω g_tφ + Ω² g_φφ)]^{-1/2}
 */
export function circularOrbitUt(r, theta, a, omega) {
  const g = metric(r, theta, a);
  const norm = -(g.g_tt + 2 * omega * g.g_tphi + omega * omega * g.g_phiphi);
  return 1 / Math.sqrt(Math.max(1e-12, norm));
}

/**
 * Total redshift factor g = ν_observed / ν_emitted for a photon of conserved
 * angular momentum L_z emitted by disk gas on a circular equatorial orbit and
 * absorbed at infinity:
 *
 *      g = E / [ u^t (E − Ω L_z) ],   with E normalised to 1.
 *
 * One factor carries *both* the gravitational redshift and the special-
 * relativistic Doppler shift, because both are just "projection of the photon
 * momentum onto an observer's 4-velocity". This is what makes the approaching
 * side of a real disk several times brighter than the receding side.
 */
export function redshiftFactor(r, a, l_z, omega = keplerOmega(r, a)) {
  const ut = circularOrbitUt(r, Math.PI / 2, a, omega);
  const emittedEnergy = ut * (1 - omega * l_z);
  return emittedEnergy > 1e-6 ? 1 / emittedEnergy : 0;
}


/* ─────────────────────────── Rotation of spacetime ─────────────────────────── */

/**
 * Frame-dragging angular velocity of a ZAMO ("locally non-rotating observer")
 * relative to the distant stars:
 *      ω = 2ar/A
 * Inside the ergosphere ω exceeds any achievable orbital rate, so "standing still"
 * stops being a possible world-line. Far away it falls off as 2J/r³ — the
 * Lense–Thirring precession measured by Gravity Probe B around Earth.
 */
export function frameDraggingOmega(r, theta, a) {
  const s = Math.sin(theta);
  return (2 * a * r) / aFactor(r, s, a);
}

/**
 * Lapse of the ZAMO observers, α = √(ΔΣ/A): the rate proper time passes for a
 * zero-angular-momentum observer relative to the time kept at infinity.
 */
export function zamoLapse(r, theta, a) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const sig = r * r + a * a * c * c;
  const d = r * r - 2 * r + a * a;
  return Math.sqrt(Math.max(0, (d * sig) / aFactor(r, s, a)));
}

/**
 * Gravitational time-dilation factor dτ/dt for an observer *hovering* at fixed
 * (r, θ):
 *      dτ/dt = √(−g_tt) = √[(Δ − a²sin²θ)/Σ]
 * Returns NaN inside the ergosphere, where hovering is not a physical world-line.
 * That is a property of the geometry, not a bug in the code.
 */
export function staticLapse(r, theta, a) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const sig = r * r + a * a * c * c;
  const d = r * r - 2 * r + a * a;
  const v = (d - a * a * s * s) / sig;
  return v > 0 ? Math.sqrt(v) : NaN;
}

/**
 * Local orthonormal triad (r̂, θ̂, φ̂) at a Boyer–Lindquist point, in Cartesian
 * components with the spin axis on +Y.
 *
 * IMPORTANT — handedness. The azimuth is defined so that it increases from +x
 * toward −z (see cartesianToBL), which makes (r̂, θ̂, φ̂) RIGHT-handed. Carter's
 * equations assume a right-handed azimuth, so with the opposite convention every
 * frame-dragging term would silently flip sign and "prograde" would mean
 * retrograde. The mapping is
 *      x = r sinθ cosφ,   y = r cosθ,   z = −r sinθ sinφ
 * which is just ordinary spherical coordinates about +Y, mirrored in z.
 */
export function blBasis(theta, phi) {
  const st = Math.sin(theta);
  const ct = Math.cos(theta);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);
  return {
    rHat: [st * cp, ct, -st * sp],
    thetaHat: [ct * cp, -st, -ct * sp],
    phiHat: [-sp, 0, -cp],
  };
}


/** Dot product of two 3-component arrays. */
export function dot3(u, v) {
  return u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
}

/**
 * Cartesian (spin axis +Y) → Boyer–Lindquist.
 * BL's "radius" is not the Euclidean radius: it is the positive root of
 *      r⁴ − r²(ρ² + y² − a²) − a²y² = 0,   ρ² = x² + z²,
 * which reduces to r = |(x,y,z)| when a = 0.
 * The azimuth is atan2(−z, x) so that the BL triad is right-handed (blBasis).
 */
export function cartesianToBL(x, y, z, a) {
  const rho2 = x * x + z * z;
  const K = rho2 + y * y - a * a;
  const r = Math.sqrt(0.5 * (K + Math.sqrt(Math.max(0, K * K + 4 * a * a * y * y))));
  const cosTheta = r > 1e-9 ? clamp(y / r, -1, 1) : 0;
  const sinTheta = Math.sqrt(Math.max(1e-12, 1 - cosTheta * cosTheta));
  return { r, theta: Math.acos(cosTheta), phi: Math.atan2(-z, x), cosTheta, sinTheta };
}

/** Unit Cartesian direction corresponding to BL angles (spin axis +Y). */
export function blDirection(theta, phi) {
  const st = Math.sin(theta);
  return [st * Math.cos(phi), Math.cos(theta), -st * Math.sin(phi)];
}


/* ─────────────────────────── SI conversions ─────────────────────────── */

/**
 * Mass in kg → geometrized length GM/c² in metres. This is the "M" used by every
 * formula above; double it for the Schwarzschild radius of a non-spinning hole.
 */
export function geometrizedMass(kg, G, c) {
  return (G * kg) / (c * c);
}

/** Geometrized length (metres of light travel time) → seconds. */
export function geometrizedTimeToSeconds(metres, c) {
  return metres / c;
}
