/**
 * mathUtils.js — small numeric helpers shared by the physics and render layers.
 * ---------------------------------------------------------------------------
 * Deliberately dependency-free: these mirror the GLSL intrinsics so that a value
 * computed on the CPU (readouts, shadow measurement) and the same value computed
 * in the shader agree.
 */

/** Restrict `v` to the closed interval [lo, hi]. */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Linear interpolation between `a` and `b` by t ∈ [0,1]. */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Inverse lerp: where does `v` sit between a and b, as a 0..1 fraction? */
export function inverseLerp(a, b, v) {
  return (v - a) / (b - a);
}

/** Hermite smoothstep — a cheap, derivative-continuous 0→1 ramp. */
export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Map v from one range to another (with clamping). */
export function remap(v, inMin, inMax, outMin, outMax) {
  return lerp(outMin, outMax, clamp(inverseLerp(inMin, inMax, v), 0, 1));
}

/**
 * Classic "sin hash" pseudo-random number in [0,1).
 * Deterministic and identical in spirit to the GLSL version used by the shader,
 * so CPU and GPU noise line up when they need to.
 */
export function hash1(n) {
  const s = Math.sin(n * 12.9898) * 43758.5453123;
  return s - Math.floor(s);
}

/** Two-input hash → [0,1). */
export function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generic explicit Runge–Kutta 4th-order step.
 *
 * @param {(y: Float64Array|number[], t: number) => number[]} f   derivative f(y, t)
 * @param {Float64Array|number[]} y  state, mutated in place
 * @param {number} t                 current independent variable
 * @param {number} h                 step size
 * @param {number[]} [scratch]       optional pre-allocated temp arrays (hot loops)
 * @returns {number} the new value of t
 *
 * This is the workhorse behind the null-geodesic integrator: RK4 gives O(h⁴)
 * local error, which is what lets a photon orbit the hole ~10 times and still
 * land on the right side of the photon ring.
 */
export function rk4Step(f, y, t, h, scratch) {
  const n = y.length;
  const k1 = scratch?.[0] ?? new Array(n);
  const k2 = scratch?.[1] ?? new Array(n);
  const k3 = scratch?.[2] ?? new Array(n);
  const k4 = scratch?.[3] ?? new Array(n);
  const tmp = scratch?.[4] ?? new Array(n);

  const f1 = f(y, t, k1);
  for (let i = 0; i < n; i++) k1[i] = f1[i];

  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k1[i];
  const f2 = f(tmp, t + 0.5 * h, k2);
  for (let i = 0; i < n; i++) k2[i] = f2[i];

  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k2[i];
  const f3 = f(tmp, t + 0.5 * h, k3);
  for (let i = 0; i < n; i++) k3[i] = f3[i];

  for (let i = 0; i < n; i++) tmp[i] = y[i] + h * k3[i];
  const f4 = f(tmp, t + h, k4);
  for (let i = 0; i < n; i++) k4[i] = f4[i];

  for (let i = 0; i < n; i++) {
    y[i] += (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  }
  return t + h;
}

/**
 * Solve f(x) = 0 on [a, b] by bisection, assuming f(a) and f(b) bracket a root.
 * Used to find critical impact parameters (the edge of the shadow).
 */
export function bisect(f, a, b, { tolerance = 1e-9, maxIterations = 100 } = {}) {
  let fa = f(a);
  let fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa * fb > 0) return NaN; // no sign change — caller picked a bad bracket

  let lo = a;
  let hi = b;
  for (let i = 0; i < maxIterations; i++) {
    const mid = 0.5 * (lo + hi);
    const fm = f(mid);
    if (fm === 0 || Math.abs(hi - lo) < tolerance) return mid;
    if (fa * fm < 0) {
      hi = mid;
      fb = fm;
    } else {
      lo = mid;
      fa = fm;
    }
  }
  return 0.5 * (lo + hi);
}
