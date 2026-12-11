/**
 * geodesics.js — how light actually travels in a Kerr spacetime.
 * ---------------------------------------------------------------------------
 * This is the module the whole simulator is built on: it integrates *null
 * geodesics*, the general-relativistic paths followed by photons. Nothing here is
 * a visual approximation — it is the separable form of the geodesic equation that
 * Carter found in 1968.
 *
 * The Kerr metric has two Killing vectors (∂_t and ∂_φ) and a rank-2 Killing
 * tensor, so a photon carries three conserved quantities:
 *
 *   E  = −p_t              energy at infinity       (normalised to 1 here)
 *   Lz =  p_φ              angular momentum about the spin axis
 *   Q  = Carter constant   "hidden" angular momentum off the equatorial plane
 *
 * With those, the coupled second-order geodesic equation splits into four
 * first-order equations that are pure quadratures (Carter 1968):
 *
 *   Σ dt/dλ  = (r²+a²)P/Δ − a(Lz − aE sin²θ)
 *   Σ dr/dλ  = σ_r √R(r),      R(r) = P² − Δ[Q + (Lz − aE)²]
 *   Σ dθ/dλ  = σ_θ √Θ(θ),      Θ(θ) = Q − cos²θ(Lz²/sin²θ − a²E²)
 *   Σ dφ/dλ  = aP/Δ + Lz/sin²θ − aE,     P = E(r²+a²) − aLz
 *
 * with σ_r, σ_θ = ±1 flipping at a turning point (where R or Θ passes through 0).
 *
 * Integration uses RK4 in a rescaled parameter s defined by dλ = Σ·ds, which
 * cancels the Σ and makes a step behave like a physical distance. This CPU module
 * is the reference implementation: render/shaders/blackhole.glsl.js runs the
 * identical equations per pixel, and js/tests/ checks this version against
 * analytic limits (4M/b light bending, the √27 M capture cross-section, the
 * Schwarzschild radii).
 */

import { clamp, rk4Step } from '../core/mathUtils.js';
import {
  cartesianToBL, blBasis, dot3, metric, aFactor, horizonRadius, redshiftFactor,
} from './kerr.js';

/** Floor on sin²θ: Boyer–Lindquist coordinates are singular on the spin axis. */
const MIN_SIN2 = 1e-10;

/**
 * Prepare a photon for tracing: convert a Cartesian position + unit direction into
 * Boyer–Lindquist coordinates and the conserved quantities (E, Lz, Q).
 *
 * @param {number[]} origin  [x,y,z] in units of M, spin axis +Y
 * @param {number[]} dir     [x,y,z] unit direction the photon starts travelling
 * @param {number} a         spin
 * @returns {object} integrator state
 */
export function initPhoton(origin, dir, a) {
  const bl = cartesianToBL(origin[0], origin[1], origin[2], a);
  const { r, theta, phi, cosTheta, sinTheta } = bl;

  const g = metric(r, theta, a);
  const A = aFactor(r, Math.sin(theta), a);
  const basis = blBasis(theta, phi);

  // Physical (orthonormal) momentum components measured by a locally non-rotating
  // observer: the direction cosines of the ray, with |p| = 1.
  const pR = dot3(dir, basis.rHat);
  const pT = dot3(dir, basis.thetaHat);
  const pP = dot3(dir, basis.phiHat);

  // …converted to coordinate-basis contravariant components.
  const sin2 = Math.max(MIN_SIN2, sinTheta * sinTheta);
  const pr = pR * Math.sqrt(Math.max(0, g.delta) / g.sigma);
  const ptheta = pT / Math.sqrt(g.sigma);
  const pphi = pP / (Math.sqrt(A / g.sigma) * Math.sqrt(sin2));

  // p^t follows from the null condition g_μν p^μ p^ν = 0, a quadratic in p^t:
  //   g_tt (p^t)² + 2 g_tφ p^φ p^t + [g_φφ(p^φ)² + g_rr(p^r)² + g_θθ(p^θ)²] = 0
  const bq = 2 * g.g_tphi * pphi;
  const cq = g.g_phiphi * pphi * pphi + g.g_rr * pr * pr + g.g_thetatheta * ptheta * ptheta;
  const disc = Math.max(0, bq * bq - 4 * g.g_tt * cq);
  // g_tt < 0 outside the horizon, so the future-directed root takes the minus sign.
  const pt = (-bq - Math.sqrt(disc)) / (2 * g.g_tt);

  // Covariant momenta → conserved quantities.
  const E = -(g.g_tt * pt + g.g_tphi * pphi);
  const Lz = g.g_tphi * pt + g.g_phiphi * pphi;
  const pTheta = g.g_thetatheta * ptheta; // p_θ
  const Q = pTheta * pTheta + cosTheta * cosTheta * ((Lz * Lz) / sin2 - a * a * E * E);

  // Normalise by E. Only the ratios Lz/E and Q/E² affect the path, and pinning
  // E = 1 keeps values well-scaled for float32 arithmetic on the GPU.
  const invE = 1 / E;
  return {
    r, theta, phi, t: 0,
    Lz: Lz * invE,
    Q: Q * invE * invE,
    sr: pR >= 0 ? 1 : -1, // radial sense of travel
    st: pT >= 0 ? 1 : -1, // polar sense of travel
    a,
  };
}

/**
 * The two effective potentials R(r), Θ(θ) and the auxiliary P, for E = 1.
 * Motion is allowed only where both are non-negative — that single statement is
 * the whole content of the conservation laws, and it is what carves out the
 * shadow: rays whose R(r) never reaches zero before hitting the horizon are lost.
 */
export function potentials(r, theta, Lz, Q, a) {
  const sin2 = Math.max(MIN_SIN2, Math.sin(theta) ** 2);
  const cos2 = 1 - sin2;
  const P = r * r + a * a - a * Lz;
  const d = r * r - 2 * r + a * a;
  const R = P * P - d * (Q + (Lz - a) * (Lz - a));
  const Theta = Q - cos2 * (Lz * Lz / sin2 - a * a);
  return { R, Theta, P, delta: d, sin2 };
}

/**
 * Right-hand side of the geodesic equation in the rescaled parameter s (dλ = Σ ds),
 * which cancels the Σ:
 *   dr/ds = σ_r√R,  dθ/ds = σ_θ√Θ,  dφ/ds = aP/Δ + Lz/sin²θ − a,  dt/ds = …
 *
 * @returns {number[]} [dr/ds, dθ/ds, dφ/ds, dt/ds]
 */
export function geodesicDerivatives(r, theta, Lz, Q, a, sr, st, out) {
  const p = potentials(r, theta, Lz, Q, a);
  const o = out ?? [0, 0, 0, 0];
  o[0] = sr * Math.sqrt(Math.max(0, p.R));
  o[1] = st * Math.sqrt(Math.max(0, p.Theta));
  o[2] = (a * p.P) / p.delta + Lz / p.sin2 - a;
  // Σ dt/dλ = (r²+a²)P/Δ − a(aE sin²θ − Lz), with E = 1.
  o[3] = ((r * r + a * a) * p.P) / p.delta + a * Lz - a * a * p.sin2;
  return o;
}

/**
 * Trace one photon backwards from the camera — the workhorse of the renderer.
 *
 * @param {number[]} origin  [x,y,z] in units of M
 * @param {number[]} dir     unit direction
 * @param {object} [opts]
 *   a                spin (default 0)
 *   maxSteps         integration budget (default 900)
 *   stepSize         target Δr per step in the strong field (default 0.12)
 *   escapeR          radius at which the ray counts as free (default 200)
 *   diskInner/diskOuter  equatorial disk annulus in M (default 6 / 40)
 *   trackDisk        collect equatorial-plane crossings (default true)
 *   requireApproach  only allow "escape" after the ray has dived inward; needed
 *                    for scattering experiments that start far away
 * @returns {object} { captured, escaped, direction, crossings, steps, coordinateTime }
 */
export function tracePhoton(origin, dir, opts = {}) {
  const a = opts.a ?? 0;
  const maxSteps = opts.maxSteps ?? 900;
  const stepSize = opts.stepSize ?? 0.08;
  const escapeR = opts.escapeR ?? 200;
  const diskInner = opts.diskInner ?? 6;
  const diskOuter = opts.diskOuter ?? 40;
  const trackDisk = opts.trackDisk ?? true;
  const requireApproach = opts.requireApproach ?? false;
  const angleTol = opts.angleTol ?? 0.03; // max Δφ per step, radians

  const rH = horizonRadius(a);
  const s = initPhoton(origin, dir, a);
  const startR = s.r;
  const approachR = 0.6 * startR;
  const crossings = [];
  const k = [0, 0, 0, 0];
  const y = [s.r, s.theta, s.phi, s.t];

  let steps = 0;
  let captured = false;
  let escaped = false;
  let approached = !requireApproach;
  let hScale = 1; // shrinks when a step is rejected, recovers slowly
  let rejects = 0; // consecutive rejected steps, so a stuck ray cannot spin forever

  // RK4 wants f(y, t); the affine parameter itself is never used, so t is dummy.
  const f = (yy) => geodesicDerivatives(yy[0], yy[1], s.Lz, s.Q, a, s.sr, s.st, k);

  for (; steps < maxSteps; steps++) {
    const prevR = y[0];
    const prevTheta = y[1];
    const prevPhi = y[2];
    const prevT = y[3];
    const prevCos = Math.cos(prevTheta);

    /*
     * Adaptive step control. Three constraints, whichever is tightest wins:
     *   1. Δr ≈ stepSize · (1 + 0.15 r)  — a fixed physical step that relaxes far
     *      from the hole, where spacetime is nearly flat.
     *   2. Δφ ≲ 0.25 rad                  — the azimuth spins fast near the hole
     *      (aP/Δ diverges at the horizon), and φ is what positions disk samples.
     *   3. never step more than halfway to the horizon, so nothing tunnels through.
     */
    const pot = potentials(y[0], y[1], s.Lz, s.Q, a);
    const radialRate = Math.sqrt(Math.max(0, pot.R)) + Math.sqrt(Math.max(0, pot.Theta));
    const phiRate = Math.abs((a * pot.P) / Math.max(1e-4, pot.delta) + s.Lz / pot.sin2 - a);
    let h = (stepSize * (1 + 0.15 * y[0]) * hScale) / Math.max(radialRate, 1e-4);
    h = Math.min(h, angleTol / Math.max(phiRate, 1e-4));
    h = Math.min(h, Math.max(0.004, 0.5 * (y[0] - rH)));
    h = Math.max(h, 1e-6);

    rk4Step(f, y, 0, h);

    /*
     * Turning points. Motion is forbidden wherever R < 0 or Θ < 0, so a step that
     * lands there has crossed a pericenter or a polar turning point. Simply
     * flipping σ is not enough: √max(R,0) = 0 at the forbidden point, so the ray
     * would freeze there and flip forever. Instead the step is *rejected* — the
     * state is rolled back to the last legal point, the sign flips, and the next
     * step retrys in the other direction with a smaller h.
     *
     * The tolerance matters. Θ is *identically* zero for a ray confined to a plane
     * through the spin axis — which is what a ray aimed straight at the hole from
     * an inclined camera is — and round-off then makes it come out as −1e-12.
     * Treating that as forbidden flips σ, rolls back, flips back, and the ray
     * jitters in place until the step budget runs out: the symptom is a ray that
     * is neither captured nor escaped. Only a genuinely negative value counts.
     */
    const tolR = 1e-9 * (pot.P * pot.P + 1);
    const tolT = 1e-9 * (Math.abs(s.Q) + a * a + 1);
    const after = potentials(y[0], y[1], s.Lz, s.Q, a);
    if (after.R < -tolR || after.Theta < -tolT) {
      if (++rejects > 32) {
        /*
         * Genuinely stuck: the allowed band is narrower than any step we can take.
         * Accept the clamped state and carry on rather than burning the remaining
         * budget — the potentials clamp the square roots, so the ray keeps moving
         * in r and φ and the outcome (capture or escape) is still decided.
         */
        rejects = 0;
        hScale = 1;
      } else {
        y[0] = prevR;
        y[1] = prevTheta;
        y[2] = prevPhi;
        y[3] = prevT;
        if (after.R < -tolR) s.sr = -s.sr;
        if (after.Theta < -tolT) s.st = -s.st;
        hScale = Math.max(0.02, hScale * 0.5);
        continue;
      }
    } else {
      rejects = 0;
    }
    hScale = Math.min(1, hScale * 1.25);

    s.r = y[0];
    s.theta = clamp(y[1], 1e-6, Math.PI - 1e-6);
    s.phi = y[2];
    s.t = y[3];
    y[1] = s.theta;

    if (s.r < rH + 1e-3) {
      captured = true; // past the event horizon: this pixel is black
      break;
    }
    if (s.r < approachR) approached = true;

    // Equatorial-plane crossing → one sample of the accretion disk. Linear
    // interpolation of r and φ across the step gives sub-step crossing accuracy.
    const nowCos = Math.cos(s.theta);
    if (trackDisk && prevCos * nowCos < 0) {
      const frac = prevCos / (prevCos - nowCos);
      const rc = prevR + (s.r - prevR) * frac;
      if (rc >= diskInner && rc <= diskOuter) {
        const pc = wrapAngle(prevPhi + (s.phi - prevPhi) * frac);
        crossings.push({
          r: rc,
          phi: pc,
          g: redshiftFactor(rc, a, s.Lz), // gravitational + Doppler shift to infinity
          direction: prevCos > 0 ? -1 : 1, // which way through the plane
        });
      }
    }

    if (approached && s.r > escapeR) {
      escaped = true;
      break;
    }
  }

  return {
    captured,
    escaped: escaped && !captured,
    steps,
    coordinateTime: s.t,
    Lz: s.Lz,
    Q: s.Q,
    crossings,
    direction: endpointDirection(s, a),
  };
}

/** Wrap an angle into [0, 2π). */
function wrapAngle(x) {
  const t = Math.PI * 2;
  return ((x % t) + t) % t;
}

/**
 * Reconstruct the Cartesian unit direction of a photon that has escaped to large r.
 * Far from the hole Boyer–Lindquist coordinates become ordinary spherical ones, so
 * the orthonormal components √(Σ/Δ)p^r, √Σ p^θ, √(A/Σ) sinθ p^φ recombine on the
 * spherical triad into a direction the star field can be sampled with.
 */
export function endpointDirection(state, a) {
  const { r, theta, phi, Lz, Q, sr, st } = state;
  const p = potentials(r, theta, Lz, Q, a);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const sig = r * r + a * a * cosT * cosT;
  const A = aFactor(r, sinT, a);

  // Contravariant components from the first-order equations…
  const pr = (sr * Math.sqrt(Math.max(0, p.R))) / sig;
  const ptheta = (st * Math.sqrt(Math.max(0, p.Theta))) / sig;
  const pphi = ((a * p.P) / p.delta + Lz / p.sin2 - a) / sig;

  // …then to physical components on the local orthonormal frame.
  const pR = pr * Math.sqrt(Math.max(1e-9, p.delta) / sig);
  const pT = ptheta * Math.sqrt(sig);
  const pP = pphi * Math.sqrt(A / sig) * sinT;

  const basis = blBasis(theta, phi);
  const v = [
    pR * basis.rHat[0] + pT * basis.thetaHat[0] + pP * basis.phiHat[0],
    pR * basis.rHat[1] + pT * basis.thetaHat[1] + pP * basis.phiHat[1],
    pR * basis.rHat[2] + pT * basis.thetaHat[2] + pP * basis.phiHat[2],
  ];
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}


/* ─────────────────────────── Numerical experiments ───────────────────────────
 * These two functions are used by the UI and the test suite to *measure* things
 * with the same integrator that draws the image, rather than quoting a formula.
 * If the integrator were wrong, the numbers below would disagree with the
 * textbook values and `npm test` would fail.
 */

const normalize = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (u, v) => [
  u[1] * v[2] - u[2] * v[1],
  u[2] * v[0] - u[0] * v[2],
  u[0] * v[1] - u[1] * v[0],
];

/**
 * Measure the black hole's shadow from a given camera position by bisecting for
 * the ray that separates capture from escape in each screen direction.
 *
 * A Kerr shadow is not a circle: frame dragging pushes the outline to one side,
 * giving the asymmetric "D" shape the Event Horizon Telescope imaged for M87*.
 * That is why this is measured rather than computed from a formula.
 *
 * @param {number[]} cameraPos [x,y,z] in units of M
 * @param {number} a spin
 * @param {object} [opts] { maxSteps, stepSize }
 * @returns {object} horizontal/vertical diameters and centre offset, in units of M,
 *                   plus the angular diameter a camera at that position would see.
 */
/**
 * Measure the black hole's shadow from a given camera position by bisecting for
 * the ray that separates capture from escape in each screen direction, then
 * converting those critical rays into impact parameters.
 *
 * The conversion is the exact one used throughout the literature (Bardeen 1973).
 * For a photon with conserved ξ = Lz/E and η = Q/E² seen at inclination i from
 * the spin axis, the position on the observer's sky — measured as a length on a
 * screen, in units of M — is
 *
 *      X = −ξ / sin i
 *      Y = ±√(η + a²cos²i − ξ²cot²i)
 *
 * For a = 0 this gives X² + Y² = ξ² + η = b², so the outline is a circle of
 * radius √27 M exactly: a useful check that the whole pipeline is honest.
 *
 * A Kerr shadow is *not* a circle — frame dragging pushes the outline sideways
 * into the asymmetric "D" the Event Horizon Telescope saw for M87*. That shape
 * has to be measured, which is what this function does.
 *
 * @param {number[]} cameraPos [x,y,z] in units of M
 * @param {number} a spin
 * @param {object} [opts] { maxSteps, stepSize, angleTol }
 * @returns {object} diameters and centre offset in units of M, plus the angular
 *                   diameter a camera at that position would measure.
 */
export function measureShadow(cameraPos, a, opts = {}) {
  const D = Math.hypot(cameraPos[0], cameraPos[1], cameraPos[2]);
  const forward = normalize([-cameraPos[0], -cameraPos[1], -cameraPos[2]]);
  const upHint = Math.abs(forward[1]) > 0.995 ? [1, 0, 0] : [0, 1, 0];
  const right = normalize(cross(forward, upHint));
  const up = normalize(cross(right, forward));

  // Inclination of the observer from the spin axis (+Y).
  const cosI = clamp(cameraPos[1] / D, -1, 1);
  const sinI = Math.max(1e-3, Math.sqrt(1 - cosI * cosI));

  const traceOpts = {
    a,
    trackDisk: false,
    maxSteps: opts.maxSteps ?? 20000,
    stepSize: opts.stepSize ?? 0.05,
    angleTol: opts.angleTol ?? 0.02,
    escapeR: D * 1.5,
  };

  /** Trace a ray aimed at screen offset `off` along `axis`; did the hole eat it? */
  const probe = (axis, off) => {
    const dir = normalize([
      forward[0] * D + axis[0] * off,
      forward[1] * D + axis[1] * off,
      forward[2] * D + axis[2] * off,
    ]);
    return tracePhoton(cameraPos, dir, traceOpts);
  };

  /** Bisect the capture/escape boundary and return the critical ray's (ξ, η). */
  const criticalRay = (axis) => {
    let lo = 0.5;
    let hi = Math.max(12, D * 0.4);
    if (!probe(axis, lo).captured) return probe(axis, lo);
    if (probe(axis, hi).captured) return probe(axis, hi);
    for (let i = 0; i < 40; i++) {
      const mid = 0.5 * (lo + hi);
      if (probe(axis, mid).captured) lo = mid;
      else hi = mid;
    }
    return probe(axis, 0.5 * (lo + hi));
  };

  /** Bardeen sky coordinates of a critical ray. */
  const skyX = (ray) => Math.abs(ray.Lz) / sinI;
  const skyY = (ray) => {
    const cot2 = (cosI * cosI) / (sinI * sinI);
    return Math.sqrt(Math.max(0, ray.Q + a * a * cosI * cosI - ray.Lz * ray.Lz * cot2));
  };

  const r_ = criticalRay(right);
  const l_ = criticalRay([-right[0], -right[1], -right[2]]);
  const u_ = criticalRay(up);
  const d_ = criticalRay([-up[0], -up[1], -up[2]]);

  const xRight = skyX(r_);
  const xLeft = skyX(l_);
  const yUp = skyY(u_);
  const yDown = skyY(d_);

  const horizontal = xRight + xLeft;
  const vertical = yUp + yDown;

  return {
    distance: D,
    inclination: Math.acos(cosI),
    // Impact-parameter sizes (units of M): what "the size of the shadow" means.
    horizontalDiameter: horizontal,
    verticalDiameter: vertical,
    radiusH: 0.5 * horizontal,
    radiusV: 0.5 * vertical,
    // Frame dragging displaces the shadow's centre from the hole's true centre.
    centreOffset: 0.5 * (xRight - xLeft),
    angularDiameterDeg: (2 * Math.atan(0.5 * horizontal / D) * 180) / Math.PI,
  };
}

/**
 * Gravitational deflection of a photon passing a mass with impact parameter b.
 *
 * Fires a photon from x = −startX travelling in +x at height y = b, then measures
 * the angle between the incoming and outgoing asymptotes. General relativity
 * predicts δ = 4M/b in the weak-field limit (twice the Newtonian/corpuscular
 * value — the famous 1919 Eddington result, and the reason the deflection test in
 * js/tests/ is worth running).
 *
 * @param {number} b  impact parameter in units of M (use b ≫ 1 for weak field)
 * @param {number} a  spin; in the equatorial plane prograde and retrograde differ
 * @param {object} [opts] { startX = 40b, maxSteps, stepSize }
 */
export function deflectionAngle(b, a = 0, opts = {}) {
  const startX = opts.startX ?? Math.max(600, 20 * b);
  // The disk/equatorial plane is y = 0 (the spin axis is +Y). A ray at z = +b
  // travelling in +x carries Lz = +b, i.e. it is prograde for a > 0; z = −b is
  // retrograde. Prograde and retrograde light bend by different amounts.
  const origin = a >= 0 ? [-startX, 0, b] : [-startX, 0, -b];
  const result = tracePhoton(origin, [1, 0, 0], {
    a,
    trackDisk: false,
    requireApproach: true,
    escapeR: startX * 0.9,
    maxSteps: opts.maxSteps ?? 400000,
    stepSize: opts.stepSize ?? 0.005,
    angleTol: opts.angleTol ?? 0.001,
  });

  const d = result.direction;
  // Angle between the outgoing asymptote and the original +x axis.
  const cos = Math.max(-1, Math.min(1, d[0]));
  return { deflection: Math.acos(cos), captured: result.captured, steps: result.steps };
}


