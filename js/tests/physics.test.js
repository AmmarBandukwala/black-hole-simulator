/**
 * physics.test.js — regression tests for the physics core.
 * ---------------------------------------------------------------------------
 * Run with `npm test`. Every assertion checks a number against an independently
 * known result — a published value, a limiting case, or a closed-form identity —
 * rather than against whatever the code happened to produce. That is what makes
 * them worth having: break a constant or flip a sign and these fail.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { C, HBAR, K_B, M_SUN, PLANCK_LENGTH } from '../core/constants.js';
import {
  horizonRadius, innerHorizonRadius, ergosphereRadius, iscoRadius,
  radiativeEfficiency, photonOrbitRadius, keplerOmega, redshiftFactor, staticLapse,
  SCHWARZSCHILD_SHADOW_RADIUS, cartesianToBL, blBasis, dot3,
} from '../physics/kerr.js';
import { tracePhoton, measureShadow, deflectionAngle } from '../physics/geodesics.js';
import {
  eddingtonLuminosity, eddingtonAccretionRate, peakTemperature, peakTemperatureRadius,
  wienPeakWavelength, diskSummary,
} from '../physics/accretion.js';
import {
  hawkingTemperature, hawkingLuminosity, evaporationTime, hawkingEntropy,
  horizonArea, surfaceGravity, massForTemperature, unruhTemperature,
} from '../physics/quantum.js';
import {
  planckSpectralRadiance, blackbodyTristimulus, blackbodyColor, buildBlackbodyLut,
} from '../physics/radiation.js';

/** Assert |actual − expected| ≤ relTol·|expected|. */
function close(actual, expected, relTol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= Math.abs(expected) * relTol,
    `${msg}: got ${actual}, expected ~${expected}`
  );
}

/* ─────────────────────────── Kerr geometry ─────────────────────────── */

test('horizon and ergosphere reproduce the Schwarzschild limits', () => {
  assert.equal(horizonRadius(0), 2);
  assert.equal(innerHorizonRadius(0), 0);
  // The ergosphere touches the horizon at the poles and reaches r = 2M at the equator.
  assert.equal(ergosphereRadius(0, 0), 2);
  close(ergosphereRadius(0.9, 0), horizonRadius(0.9), 1e-12, 'polar ergosphere = horizon');
  close(ergosphereRadius(0.9, Math.PI / 2), 2, 1e-12, 'equatorial ergosphere');
});

test('extremal Kerr has r+ = r− = M and vanishing surface gravity', () => {
  close(horizonRadius(1), 1, 1e-12, 'r+ at a* = 1');
  close(innerHorizonRadius(1), 1, 1e-12, 'r− at a* = 1');
  close(surfaceGravity(M_SUN, 1), 0, 1e-6, 'κ → 0 for an extremal hole');
});

test('ISCO runs from 6M static to M at extremal prograde', () => {
  assert.equal(iscoRadius(0), 6);
  // The extremal limit is r = M, where ISCO, photon orbit and horizon coincide.
  // iscoRadius clamps a* just below 1 to avoid the singular form of the formula.
  close(iscoRadius(0.999999), 1, 0.02, 'ISCO approaching a* = 1');
  close(iscoRadius(0.5), 4.2334, 1e-3, 'ISCO at a* = 0.5');
  close(iscoRadius(-0.5), 7.5545, 1e-3, 'retrograde ISCO is wider');
});

test('radiative efficiency matches the textbook values', () => {
  close(radiativeEfficiency(0), 1 - Math.sqrt(8 / 9), 1e-9, 'η at a* = 0');
  close(radiativeEfficiency(0.998), 0.32, 0.02, 'η near the Thorne limit');
  // η → 1 − 1/√3 ≈ 0.423 as a* → 1: the extremal limit, approached from below.
  close(radiativeEfficiency(0.999999), 1 - 1 / Math.sqrt(3), 0.025, 'η approaching a* = 1');
});

test('photon orbits bracket the Schwarzschild value of 3M', () => {
  close(photonOrbitRadius(0, true), 3, 1e-9, 'circular photon orbit, a* = 0');
  close(photonOrbitRadius(1, true), 1, 1e-9, 'prograde photon orbit, extremal');
  close(photonOrbitRadius(1, false), 4, 1e-9, 'retrograde photon orbit, extremal');
  assert.ok(photonOrbitRadius(0.9, true) < 3 && photonOrbitRadius(0.9, false) > 3);
});

test('the Schwarzschild shadow radius is √27 M', () => {
  close(SCHWARZSCHILD_SHADOW_RADIUS, Math.sqrt(27), 1e-12, '√27');
});

test('static lapse tends to 1 at infinity and is NaN inside the ergosphere', () => {
  close(staticLapse(1e6, Math.PI / 2, 0.9), 1, 1e-5, 'asymptotic flatness');
  assert.ok(Number.isNaN(staticLapse(horizonRadius(0.9) + 1e-3, Math.PI / 2, 0.9)));
});

test('Boyer–Lindquist round-trip is consistent and right-handed', () => {
  const a = 0.7;
  const bl = cartesianToBL(3, 1.2, -2.5, a);
  const basis = blBasis(bl.theta, bl.phi);

  // y = r cosθ is exact. The transverse radius is ρ² = (r² + a²) sin²θ, because the
  // full BL→Cartesian map also rotates the transverse plane by δ = arctan(a/r).
  close(bl.r * Math.cos(bl.theta), 1.2, 1e-9, 'y round-trip');
  close((bl.r * bl.r + a * a) * Math.sin(bl.theta) ** 2, 3 * 3 + 2.5 * 2.5, 1e-9,
    'transverse radius round-trip');
  // φ is defined as atan2(−z, x), which is what makes the triad right-handed.
  close(Math.atan2(2.5, 3), bl.phi, 1e-12, 'azimuth round-trip');

  /*
   * The defining relation, and the one that catches a wrong variable in the
   * quadratic: ρ² = x² + z² must equal (r² + a²) sin²θ exactly. Getting this wrong
   * mis-locates the camera in r for any spinning hole, which silently distorts the
   * whole image rather than throwing an error.
   */
  for (const [px, py, pz] of [[3, 1.2, -2.5], [0.5, 9, 0.5], [-7, -3, 4], [12, 0.05, 0]]) {
    const q = cartesianToBL(px, py, pz, 0.9);
    close((q.r * q.r + 0.81) * (1 - q.cosTheta * q.cosTheta), px * px + pz * pz, 1e-9,
      `ρ² identity at (${px}, ${py}, ${pz})`);
    close(q.r * q.cosTheta, py, 1e-9, 'y = r cosθ');
  }

  // r̂ · (θ̂ × φ̂) = +1 for a right-handed triad — Carter's equations assume it.
  const [rH, tH, pH] = [basis.rHat, basis.thetaHat, basis.phiHat];
  const cross = [
    tH[1] * pH[2] - tH[2] * pH[1],
    tH[2] * pH[0] - tH[0] * pH[2],
    tH[0] * pH[1] - tH[1] * pH[0],
  ];
  close(dot3(cross, rH), 1, 1e-9, 'triad handedness');
});

/* ─────────────────────────── Geodesics ─────────────────────────── */

test('a ray aimed at the hole is captured; a wide ray escapes', () => {
  const headOn = tracePhoton([0, 0, 60], [0, 0, -1], { a: 0, escapeR: 90 });
  assert.equal(headOn.captured, true, 'radial infall must be captured');

  // 12M of impact parameter is well outside the √27 M ≈ 5.2M capture cross-section.
  const wide = tracePhoton([-60, 0, 12], [1, 0, 0], { a: 0, escapeR: 90, trackDisk: false });
  assert.equal(wide.captured, false, 'a ray 12M off-axis must escape');
});

test('light bends by the Einstein value 4M/b in the weak field', () => {
  const { deflection, captured } = deflectionAngle(120, 0);
  assert.equal(captured, false);
  // δ = 4M/b is only the leading term; second order adds (15π/4)(M/b)², so the
  // comparison has to allow for the term that is not being tested here.
  close(deflection, 4 / 120, 0.06, 'deflection at b = 120M');
});

test('the measured shadow is 2√27 M when a* = 0, at any inclination', () => {
  for (const incl of [20, 55, 85]) {
    const th = (incl * Math.PI) / 180;
    const s = measureShadow([60 * Math.sin(th), 60 * Math.cos(th), 0], 0);
    close(s.horizontalDiameter, 2 * Math.sqrt(27), 0.02, `shadow width at ${incl}°`);
    close(s.verticalDiameter, 2 * Math.sqrt(27), 0.02, `shadow height at ${incl}°`);
  }
});

test('spin makes the shadow smaller, asymmetric and off-centre', () => {
  const pos = [0, 0, 60];
  const still = measureShadow(pos, 0);
  const spinning = measureShadow(pos, 0.9);
  assert.ok(spinning.horizontalDiameter < still.horizontalDiameter, 'shadow shrinks with spin');
  assert.ok(Math.abs(spinning.centreOffset) > 0.05, 'frame dragging displaces the centre');
  assert.notEqual(
    spinning.horizontalDiameter.toFixed(3),
    spinning.verticalDiameter.toFixed(3),
    'the shadow must not stay circular'
  );
});

test('a spinning hole measured from an inclined camera gives every ray an outcome', () => {
  /*
   * Regression guard for two bugs that do not throw: a ray whose Carter Θ is
   * identically zero jittering at a polar turning point until the budget runs out,
   * and a wrong variable in the Cartesian→BL radius quadratic. Both show up as
   * pixels that are neither captured nor escaped, so the check is that the shadow
   * boundary stays a smooth, finite, sensible size as the camera moves off-axis.
   */
  const D = 60;
  for (const incl of [15, 35, 55, 75, 89]) {
    const th = (incl * Math.PI) / 180;
    const pos = [D * Math.sin(th), D * Math.cos(th), 0];
    const s = measureShadow(pos, 0.9);
    for (const [name, v] of [['H', s.horizontalDiameter], ['V', s.verticalDiameter]]) {
      assert.ok(Number.isFinite(v) && v > 3 && v < 12, `a* = 0.9 at ${incl}°: ${name} = ${v}`);
    }
  }
});

/* ─────────────────────────── Accretion ─────────────────────────── */

test('Eddington luminosity is 1.26e31 W per solar mass', () => {
  close(eddingtonLuminosity(M_SUN) / 1.26e31, 1, 0.02, 'L_Edd per M☉');
  // Ṁ_Edd = L_Edd/ηc²: 2.45e15 kg/s for one solar mass at η = 0.0572, i.e. 2.2e-8 M☉/yr.
  close(eddingtonAccretionRate(M_SUN, 0), 2.45e15, 0.03, 'Ṁ_Edd for a static hole');
});

test('the disk temperature peak sits at (49/36)·r_in', () => {
  close(peakTemperatureRadius(0), (49 / 36) * iscoRadius(0), 1e-9, 'peak radius');
  close(peakTemperatureRadius(0.998), (49 / 36) * iscoRadius(0.998), 1e-9, 'peak radius, fast spin');
});

test('a 10 M☉ hole at the Eddington rate is an X-ray source', () => {
  const M = 10 * M_SUN;
  const t = peakTemperature({ massKg: M, a: 0, mdot: eddingtonAccretionRate(M, 0) });
  close(t, 8.6e6, 0.1, 'T_peak');
  assert.ok(wienPeakWavelength(t) < 1e-8, 'emission must peak in the X-ray band');
});

test('disk temperature scales as M^-1/4 at fixed Eddington ratio', () => {
  const small = peakTemperature({
    massKg: M_SUN, a: 0, mdot: eddingtonAccretionRate(M_SUN, 0),
  });
  const big = peakTemperature({
    massKg: 1e6 * M_SUN, a: 0, mdot: eddingtonAccretionRate(1e6 * M_SUN, 0),
  });
  close(small / big, 1e6 ** 0.25, 0.02, 'M^-1/4 scaling');
});

test('the redshift factor is 1 at infinity and strongly asymmetric near a Kerr hole', () => {
  close(redshiftFactor(1e5, 0, keplerOmega(1e5, 0)), 1, 1e-3, 'no shift at infinity');

  const r = iscoRadius(0.9);
  const approaching = redshiftFactor(r, 0.9, 3.2);
  const receding = redshiftFactor(r, 0.9, -3.2);
  assert.ok(approaching > receding * 1.5, 'Doppler beaming must be strongly asymmetric');
});

/* ─────────────────────────── Quantum ─────────────────────────── */

test('a solar-mass hole has a Hawking temperature of 6.2e-8 K', () => {
  close(hawkingTemperature(M_SUN), 6.17e-8, 0.02, 'T_H');
  close(hawkingLuminosity(M_SUN), 9.0e-29, 0.05, 'P_H');
  close(evaporationTime(M_SUN) / 3.15576e7, 2.1e67, 0.05, 'lifetime in years');
});

test('a heavier hole is colder and lives much longer', () => {
  close(hawkingTemperature(M_SUN) / hawkingTemperature(8 * M_SUN), 8, 1e-9, 'T ∝ 1/M');
  close(evaporationTime(2 * M_SUN) / evaporationTime(M_SUN), 8, 1e-9, 'τ ∝ M³');
});

test('Bekenstein–Hawking entropy is a quarter of the area in Planck units', () => {
  const entropy = hawkingEntropy(M_SUN, 0) / K_B;
  close(entropy, 1.05e77, 0.05, 'S/k_B for 1 M☉');
  close(horizonArea(M_SUN, 0) / (4 * PLANCK_LENGTH ** 2), entropy, 1e-6, 'S = A/4ℓ_P²');
});

test('the CMB crossover mass is lunar, not astrophysical', () => {
  close(massForTemperature(2.72548), 4.5e22, 0.05, 'M where T_H = T_CMB');
});

test('the Unruh temperature for 1 g is 4e-20 K', () => {
  close(unruhTemperature(9.80665), 3.98e-20, 0.03, 'T_U');
});

test('Hawking temperature follows from the surface gravity', () => {
  for (const a of [0, 0.5, 0.9]) {
    const kappa = surfaceGravity(5 * M_SUN, a);
    close(
      (HBAR * kappa) / (2 * Math.PI * C * K_B),
      hawkingTemperature(5 * M_SUN, a),
      1e-9,
      `T_H = ℏκ/2πk_Bc at a* = ${a}`
    );
  }
});

/* ─────────────────────────── Radiation ─────────────────────────── */

test('the Planckian locus matches published CIE 1931 chromaticity', () => {
  // Reference values for the 2° observer, computed from the full 1 nm tabulation.
  const checks = [
    [2000, 0.5267, 0.4133],
    [3000, 0.4369, 0.4041],
    [5000, 0.3451, 0.3516],
    [6500, 0.3135, 0.3236],
    [10000, 0.2806, 0.2883],
  ];
  for (const [T, xr, yr] of checks) {
    const { x, y } = blackbodyTristimulus(T);
    close(x, xr, 0.005, `CIE x at ${T} K`);
    close(y, yr, 0.005, `CIE y at ${T} K`);
  }
});

test('blackbody colour runs red → white → blue with temperature', () => {
  const cool = blackbodyColor(2500);
  const mid = blackbodyColor(6500);
  const hot = blackbodyColor(20000);
  assert.ok(cool[0] > cool[2], 'a cool source is red-dominant');
  assert.ok(hot[2] > hot[0], 'a hot source is blue-dominant');
  assert.ok(mid[0] > 0.9 && mid[1] > 0.9, 'a 6500 K source is nearly white');
});

test('Planck radiance peaks where Wien’s law says it should', () => {
  const T = 5800;
  let best = 0;
  let bestLambda = 0;
  for (let l = 200; l <= 2000; l += 0.5) {
    const b = planckSpectralRadiance(l, T);
    if (b > best) {
      best = b;
      bestLambda = l;
    }
  }
  close(bestLambda, 2.897771955e6 / T, 0.01, 'Wien peak in nm');
});

test('the blackbody lookup table is finite and normalised', () => {
  const lut = buildBlackbodyLut(64);
  assert.equal(lut.data.length, 64 * 4);
  for (let i = 0; i < 64; i++) {
    for (let c = 0; c < 3; c++) {
      const v = lut.data[i * 4 + c];
      assert.ok(v >= 0 && v <= 1 && Number.isFinite(v), `LUT entry out of range at ${i}`);
    }
    const peak = Math.max(lut.data[i * 4], lut.data[i * 4 + 1], lut.data[i * 4 + 2]);
    close(peak, 1, 1e-6, `LUT row ${i} must be normalised`);
  }
});

/* ─────────────────────────── Consistency ─────────────────────────── */

test('diskSummary agrees with its own parts', () => {
  const M = 21.2 * M_SUN;
  const a = 0.97;
  const mdot = 0.35 * eddingtonAccretionRate(M, a);
  const s = diskSummary(M, a, mdot);
  close(s.luminosity, radiativeEfficiency(a) * mdot * C * C, 1e-12, 'L = ηṁc²');
  close(s.eddingtonRatio, s.luminosity / eddingtonLuminosity(M), 1e-12, 'L/L_Edd');
  assert.ok(s.rPeak > s.rIn, 'the temperature peak lies outside the inner edge');
});
