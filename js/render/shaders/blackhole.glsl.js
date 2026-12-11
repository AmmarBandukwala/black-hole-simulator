/**
 * blackhole.glsl.js — the fragment shader that draws the universe as seen near a
 * Kerr black hole.
 * ---------------------------------------------------------------------------
 * This is the GPU twin of js/physics/geodesics.js. For every pixel it:
 *
 *   1. builds a ray from the camera,
 *   2. converts it to Boyer–Lindquist coordinates and extracts the conserved
 *      quantities (E = 1, Lz, Q) that make Kerr geodesics integrable,
 *   3. integrates Carter's equations with RK4, adaptively stepping,
 *   4. every time the ray crosses the equatorial plane it samples the accretion
 *      disk — temperature from the Novikov–Thorne profile, colour from a real
 *      Planck-law blackbody LUT, brightness from the exact relativistic shift
 *      factor g = E/[uᵗ(E − ΩLz)] raised to the fourth power,
 *   5. once the ray escapes, it looks up the star field in the ray's *bent*
 *      final direction — which is what produces the Einstein ring, the photon
 *      ring and the secondary image of the disk seen above and below the hole.
 *
 * Units: geometrized, M = 1, spin axis +Y. So the horizon of a static hole sits
 * at r = 2 and the photon sphere at r = 3, whatever the real mass is.
 *
 * Written in GLSL ES 1.00 (three.js's default) with a constant loop bound and a
 * conditional break, because ES 1.00 forbids loops whose bound is a uniform.
 */

export const BLACKHOLE_VERTEX = /* glsl */ `
varying vec2 vScreen;

void main() {
  // Fullscreen triangle/quad: position already spans clip space.
  vScreen = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const BLACKHOLE_FRAGMENT = /* glsl */ `
precision highp float;

varying vec2 vScreen;

// ── camera ──────────────────────────────────────────────────────────────────
uniform vec3  uCamPos;        // units of M
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform vec3  uCamForward;
uniform float uFovScale;      // tan(fov/2)
uniform float uAspect;

// ── spacetime ───────────────────────────────────────────────────────────────
uniform float uSpin;          // a* = Jc/GM², 0 … 0.998
uniform float uLensing;       // 0 = straight rays (flat spacetime), 1 = full GR
uniform float uMaxSteps;      // integration budget per ray
uniform float uStepSize;      // Δr per step near the hole, in M
uniform float uAngleTol;      // max Δφ per step, radians
uniform float uEscapeR;       // radius at which a ray is considered free

// ── accretion disk ──────────────────────────────────────────────────────────
uniform float uShowDisk;
uniform float uDiskInner;     // M (normally the ISCO)
uniform float uDiskOuter;     // M
uniform float uTempPeak;      // K, temperature at the temperature peak
uniform float uDiskBrightness;
uniform float uDiskOpacity;   // optical depth per crossing
uniform float uTurbulence;    // 0 = smooth, 1 = fully turbulent
uniform float uDiskTime;      // simulated time, drives differential rotation

// ── blackbody colour lookup (log2 temperature) ──────────────────────────────
uniform sampler2D uBlackbody;
uniform float uLutLogMin;
uniform float uLutLogMax;

// ── background and grade ────────────────────────────────────────────────────
uniform float uShowStars;
uniform float uStarBrightness;
uniform float uExposure;

#define MAX_STEPS 2400
#define PI 3.141592653589793

/* ───────────────────────── noise ───────────────────────── */

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

/** Smooth value noise on a 2-D lattice. */
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i + vec2(0.0, 0.0)), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y);
}

/** Four-octave fractal brownian motion — the disk's turbulent texture. */
float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v;
}

/* ───────────────────── Kerr geometry helpers ─────────────────────
   Σ = r² + a²cos²θ,  Δ = r² − 2r + a²,  A = (r²+a²)² − Δa²sin²θ  */

float a2() { return uSpin * uSpin; }

float sigmaOf(float r, float cosTheta) {
  return r * r + a2() * cosTheta * cosTheta;
}

float deltaOf(float r) {
  return r * r - 2.0 * r + a2();
}

float aFactorOf(float r, float sinTheta) {
  float r2 = r * r;
  float s = r2 + a2();
  return s * s - deltaOf(r) * a2() * sinTheta * sinTheta;
}

/**
 * The Carter potentials. Motion is allowed only where R ≥ 0 and Θ ≥ 0; that one
 * inequality is what carves the shadow out of the sky.
 * Returns (R, Θ, P, sin²θ).
 */
vec4 potentials(float r, float theta, float Lz, float Q) {
  float sin2 = max(1e-10, sin(theta) * sin(theta));
  float cos2 = 1.0 - sin2;
  float P = r * r + a2() - uSpin * Lz;
  float d = r * r - 2.0 * r + a2();
  float lzMinusA = Lz - uSpin;
  float R = P * P - d * (Q + lzMinusA * lzMinusA);
  float Theta = Q - cos2 * (Lz * Lz / sin2 - a2());
  return vec4(R, Theta, P, sin2);
}

/**
 * Right-hand side of Carter's equations in the rescaled parameter s (dλ = Σ ds),
 * which cancels the Σ divisor:
 *   dr/ds = σ_r√R,  dθ/ds = σ_θ√Θ,  dφ/ds = aP/Δ + Lz/sin²θ − a
 */
vec3 derivatives(float r, float theta, float Lz, float Q, float sr, float st) {
  vec4 p = potentials(r, theta, Lz, Q);
  float d = max(1e-6, r * r - 2.0 * r + a2());
  return vec3(
    sr * sqrt(max(p.x, 0.0)),
    st * sqrt(max(p.y, 0.0)),
    uSpin * p.z / d + Lz / p.w - uSpin);
}

/** Smooth value noise on a 3-D lattice — used for the galactic dust band. */
float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = hash13(i + vec3(0.0, 0.0, 0.0));
  float b = hash13(i + vec3(1.0, 0.0, 0.0));
  float c = hash13(i + vec3(0.0, 1.0, 0.0));
  float d = hash13(i + vec3(1.0, 1.0, 0.0));
  float e = hash13(i + vec3(0.0, 0.0, 1.0));
  float f2 = hash13(i + vec3(1.0, 0.0, 1.0));
  float g = hash13(i + vec3(0.0, 1.0, 1.0));
  float h = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(a, b, u.x), mix(c, d, u.x), u.y),
    mix(mix(e, f2, u.x), mix(g, h, u.x), u.y),
    u.z);
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p = p * 2.07 + vec3(11.3, 7.7, 3.1);
    a *= 0.5;
  }
  return v;
}

/* ───────────── Cartesian (spin axis +Y) → Boyer–Lindquist ─────────────
   r is the positive root of r⁴ − r²(ρ² + y² − a²) − a²y² = 0, ρ² = x² + z².
   The azimuth is atan(−z, x) so the BL triad is right-handed; getting that
   backwards would silently flip the sign of every frame-dragging term.      */

float blRadius(vec3 p) {
  float rho2 = p.x * p.x + p.z * p.z;
  float K = rho2 + p.y * p.y - a2();
  // The last term under the outer root is a²·(axial coordinate)², never a²ρ²:
  // the axial coordinate here is y, because the spin axis is +Y.
  return sqrt(0.5 * (K + sqrt(max(0.0, K * K + 4.0 * a2() * p.y * p.y))));
}

/**
 * Turn a Cartesian ray into Boyer–Lindquist coordinates plus the conserved
 * quantities Lz = p_φ/E and Q = Carter/E², with the energy normalised to 1.
 *
 * We never need pᵗ as a state variable: the null condition g_μν p^μ p^ν = 0 is a
 * quadratic in p^t, and p^t is only needed once, to build Lz and Q. From then on
 * the entire trajectory follows from (Lz, Q) alone — which is what makes this
 * cheap enough to run per pixel.
 */
void initRay(
  vec3 pos, vec3 dir,
  out float r, out float theta, out float phi,
  out float Lz, out float Q, out float sr, out float st) {

  r = blRadius(pos);
  float cosT = clamp(pos.y / max(r, 1e-6), -1.0, 1.0);
  theta = acos(cosT);
  phi = atan(-pos.z, pos.x);

  float sinT = sin(theta);
  float cp = cos(phi);
  float sp = sin(phi);

  // Orthonormal BL triad expressed in Cartesian components.
  vec3 rHat = vec3(sinT * cp, cosT, -sinT * sp);
  vec3 tHat = vec3(cosT * cp, -sinT, -cosT * sp);
  vec3 pHat = vec3(-sp, 0.0, -cp);

  // Physical direction cosines of the ray…
  float pR = dot(dir, rHat);
  float pT = dot(dir, tHat);
  float pP = dot(dir, pHat);

  // …converted to coordinate-basis components.
  float sin2 = max(1e-10, sinT * sinT);
  float sig = r * r + a2() * cosT * cosT;
  float dlt = r * r - 2.0 * r + a2();
  float A = aFactorOf(r, sinT);

  float pr = pR * sqrt(max(0.0, dlt) / sig);
  float pth = pT / sqrt(sig);
  float pph = pP / (sqrt(A / sig) * sqrt(sin2));

  // Metric at the camera.
  float gtt = -(1.0 - 2.0 * r / sig);
  float gtp = -2.0 * uSpin * r * sin2 / sig;
  float gpp = (r * r + a2() + 2.0 * a2() * r * sin2 / sig) * sin2;

  // Null condition → future-directed p^t.
  float bq = 2.0 * gtp * pph;
  float cq = gpp * pph * pph + (sig / max(dlt, 1e-6)) * pr * pr + sig * pth * pth;
  float disc = max(0.0, bq * bq - 4.0 * gtt * cq);
  float pt = (-bq - sqrt(disc)) / (2.0 * gtt);

  // Conserved quantities, normalised so E = 1.
  float E = max(1e-6, -(gtt * pt + gtp * pph));
  Lz = (gtp * pt + gpp * pph) / E;
  float pTheta = (sig * pth) / E;
  Q = pTheta * pTheta + cosT * cosT * (Lz * Lz / sin2 - a2());

  sr = pR >= 0.0 ? 1.0 : -1.0;
  st = pT >= 0.0 ? 1.0 : -1.0;
}

/* ───────────────────────── accretion disk ─────────────────────────
   Novikov–Thorne: T⁴ ∝ r⁻³(1 − √(r_in/r)), normalised so the profile's maximum
   equals uTempPeak. The maximum sits at r = (49/36)·r_in, where the
   un-normalised expression raised to the ¼ equals 0.48755.                */

const float DISK_PEAK_FACTOR = 0.48755;

float diskTempK(float r) {
  if (r < uDiskInner) return 0.0;
  float x = uDiskInner / r;
  float f = x * x * x * (1.0 - sqrt(x));
  if (f <= 0.0) return 0.0;
  return uTempPeak * pow(f, 0.25) / DISK_PEAK_FACTOR;
}

/** Keplerian angular velocity dφ/dt = 1/(r^{3/2} + a) — the prograde branch. */
float keplerOmega(float r) {
  return 1.0 / (pow(r, 1.5) + uSpin);
}

/**
 * Exact redshift factor g = ν_obs/ν_emit for light emitted by disk gas on a
 * circular equatorial orbit and received at infinity:
 *      g = E / [ uᵗ (E − Ω Lz) ],   E = 1
 * with uᵗ from normalising the 4-velocity at the equator, where
 *      Σ = r²,  g_tt = −(1 − 2/r),  g_tφ = −2a/r,  g_φφ = r² + a² + 2a²/r.
 * One expression, two physical effects: gravitational redshift and the
 * special-relativistic Doppler boost of the approaching side.
 */
float redshiftFactor(float r, float Lz) {
  float omega = keplerOmega(r);
  float gtt = -(1.0 - 2.0 / r);
  float gtp = -uSpin / r;
  float gpp = r * r + a2() + 2.0 * a2() / r;
  float norm = -(gtt + 2.0 * omega * gtp + omega * omega * gpp);
  float ut = 1.0 / sqrt(max(1e-8, norm));
  float emitted = ut * (1.0 - omega * Lz);
  return emitted > 1e-4 ? 1.0 / emitted : 0.0;
}

/** Sample the Planck-law colour lookup table (log2 temperature axis). */
vec3 blackbodyColor(float kelvin) {
  float u = (log2(max(kelvin, 1.0)) - uLutLogMin) / (uLutLogMax - uLutLogMin);
  return texture2D(uBlackbody, vec2(clamp(u, 0.0, 1.0), 0.5)).rgb;
}

/**
 * Emission from one crossing of the disk plane.
 *
 * Brightness is the Stefan–Boltzmann law applied to the *observed* temperature,
 * I_bol = σT_obs⁴/π with T_obs = gT, so the g⁴ beaming factor falls out for free.
 * The colour comes from the Planck LUT at that same T_obs: a blueshifted patch is
 * both brighter and bluer, exactly as a real disk appears.
 */
vec3 diskEmission(float r, float phi, float Lz, out float opacity) {
  float T = diskTempK(r);
  float Tobs = T * redshiftFactor(r, Lz);

  vec3 tint = blackbodyColor(Tobs);
  float flux = pow(Tobs / max(uTempPeak, 1.0), 4.0);

  // Turbulence that shears at the local orbital rate, so the inner disk visibly
  // laps the outer disk instead of rotating rigidly.
  float shear = phi - keplerOmega(r) * uDiskTime;
  float n = fbm2(vec2(log(r) * 5.0, shear * 2.0));
  float pattern = mix(1.0, 0.30 + 1.55 * n, uTurbulence);

  float edge =
    smoothstep(uDiskInner, uDiskInner * 1.08, r) *
    (1.0 - smoothstep(uDiskOuter * 0.65, uDiskOuter, r));

  opacity = uDiskOpacity * edge * mix(1.0, 0.45 + 1.1 * n, uTurbulence);
  return tint * flux * pattern * edge * uDiskBrightness;
}

/* ───────────────────────── the star field ─────────────────────────
   Procedural, so there is no texture to ship. Stars live on a hashed lattice
   in direction space: dir*scale lands on a sphere of radius 'scale', each unit
   cell holding at most one star. */

float starLayer(vec3 dir, float scale, float density) {
  vec3 p = dir * scale;
  vec3 ip = floor(p);
  float h = hash13(ip);
  if (h > density) return 0.0;

  vec3 centre = ip + vec3(hash13(ip + 1.3), hash13(ip + 2.7), hash13(ip + 4.1));
  float d = length(p - centre);
  float radius = 0.05 + 0.11 * hash13(ip + 5.5);
  float core = smoothstep(radius, 0.0, d);
  float glow = smoothstep(radius * 4.0, 0.0, d) * 0.18;
  // A realistic luminosity function: many faint, a few very bright.
  return (core * core + glow) * pow(hash13(ip + 9.1), 3.0);
}

vec3 starField(vec3 dir) {
  vec3 col = vec3(0.0);
  col += starLayer(dir, 90.0, 0.030) * vec3(0.85, 0.90, 1.00);
  col += starLayer(dir, 170.0, 0.022) * vec3(1.00, 0.94, 0.86);
  col += starLayer(dir, 320.0, 0.016) * vec3(0.92, 0.96, 1.00);

  // Galactic band: a dust-lit plane plus clumpy nebularity, tilted relative to
  // the black hole's spin axis so the two structures never look aligned.
  vec3 galacticAxis = normalize(vec3(0.34, 0.86, -0.38));
  float band = exp(-pow(dot(dir, galacticAxis) / 0.17, 2.0));
  float clumps = fbm3(dir * 3.4);
  float dust = fbm3(dir * 9.0 + 4.7);
  vec3 milk = mix(vec3(0.16, 0.20, 0.34), vec3(0.42, 0.38, 0.44), clumps);
  col += milk * band * (0.20 + 0.85 * clumps) * (0.45 + 0.75 * dust) * 0.35;

  // Faint isotropic sky so deep space is not perfectly black.
  col += vec3(0.0022, 0.0030, 0.0055);
  return col * uStarBrightness;
}

/**
 * Reconstruct the Cartesian direction of a ray that has climbed out of the
 * potential well. Far from the hole Boyer–Lindquist coordinates become ordinary
 * spherical ones, so the orthonormal components √(Σ/Δ)pʳ, √Σ p^θ, √(A/Σ)sinθ p^φ
 * recombine on the spherical triad — and that final direction is what we look the
 * stars up with. Every star near the hole is displaced by this step: that is what
 * gravitational lensing *is*, not a distortion filter applied afterwards.
 */
vec3 escapeDirection(float r, float theta, float phi, float Lz, float Q, float sr, float st) {
  vec4 p = potentials(r, theta, Lz, Q);
  float cosT = cos(theta);
  float sinT = sin(theta);
  float sig = r * r + a2() * cosT * cosT;
  float dlt = max(1e-6, r * r - 2.0 * r + a2());
  float A = aFactorOf(r, sinT);

  float pr = sr * sqrt(max(p.x, 0.0)) / sig;
  float pth = st * sqrt(max(p.y, 0.0)) / sig;
  float pph = (uSpin * p.z / dlt + Lz / p.w - uSpin) / sig;

  float pR = pr * sqrt(dlt / sig);
  float pT = pth * sqrt(sig);
  float pP = pph * sqrt(A / sig) * sinT;

  vec3 rHat = vec3(sinT * cos(phi), cosT, -sinT * sin(phi));
  vec3 tHat = vec3(cosT * cos(phi), -sinT, -cosT * sin(phi));
  vec3 pHat = vec3(-sin(phi), 0.0, -cos(phi));

  return normalize(pR * rHat + pT * tHat + pP * pHat + vec3(1e-8));
}

/**
 * Integrate one null geodesic and accumulate everything it sees.
 *
 * This loop is the GPU twin of tracePhoton() in js/physics/geodesics.js:
 * adaptive RK4, rejected steps at turning points, and equatorial-plane crossings
 * sampled for disk emission with exponential absorption — so a ray that passes
 * through the disk twice (the famous secondary image) is attenuated twice.
 */
vec3 trace(vec3 origin, vec3 dir) {
  vec3 colour = vec3(0.0);

  /*
   * Flat-spacetime mode: straight lines, no redshift. Not a cheat but the control
   * experiment — toggle it and see exactly how much of the image (the ring around
   * the shadow, the arc above the hole, the doubled disk) is pure curvature.
   */
  if (uLensing < 0.5) {
    if (uShowStars > 0.5) colour += starField(dir);
    if (uShowDisk > 0.5 && abs(dir.y) > 1e-6) {
      float t = -origin.y / dir.y;
      if (t > 0.0) {
        vec3 hit = origin + dir * t;
        float rFlat = length(hit.xz);
        if (rFlat > uDiskInner && rFlat < uDiskOuter) {
          float op;
          colour += diskEmission(rFlat, atan(-hit.z, hit.x), 0.0, op);
        }
      }
    }
    return colour;
  }

  float r, theta, phi, Lz, Q, sr, st;
  initRay(origin, dir, r, theta, phi, Lz, Q, sr, st);

  float rH = 1.0 + sqrt(max(0.0, 1.0 - a2()));
  float transmittance = 1.0;
  float hScale = 1.0;
  int rejects = 0;
  bool captured = false;

  for (int i = 0; i < MAX_STEPS; i++) {
    if (float(i) >= uMaxSteps) break;
    if (transmittance < 0.008) break; // optically thick between us and the sky

    float prevR = r;
    float prevPhi = phi;
    float prevCos = cos(theta);

    /*
     * Adaptive step — three constraints, tightest wins:
     *   Δr ≈ uStepSize·(1 + 0.15r)  a physical step that relaxes far from the hole
     *   Δφ ≤ uAngleTol              the azimuth spins fastest near the horizon
     *   never more than half the remaining distance to the horizon
     */
    vec4 p = potentials(r, theta, Lz, Q);
    float d = max(1e-6, r * r - 2.0 * r + a2());
    float radialRate = sqrt(max(p.x, 0.0)) + sqrt(max(p.y, 0.0));
    float phiRate = abs(uSpin * p.z / d + Lz / p.w - uSpin);

    float h = (uStepSize * (1.0 + 0.15 * r) * hScale) / max(radialRate, 1e-4);
    h = min(h, uAngleTol / max(phiRate, 1e-4));
    h = min(h, max(0.004, 0.5 * (r - rH)));
    h = max(h, 1e-6);

    // ── one explicit RK4 step ──
    vec3 k1 = derivatives(r, theta, Lz, Q, sr, st);
    vec3 k2 = derivatives(r + 0.5 * h * k1.x, theta + 0.5 * h * k1.y, Lz, Q, sr, st);
    vec3 k3 = derivatives(r + 0.5 * h * k2.x, theta + 0.5 * h * k2.y, Lz, Q, sr, st);
    vec3 k4 = derivatives(r + h * k3.x, theta + h * k3.y, Lz, Q, sr, st);
    vec3 k = k1 + 2.0 * k2 + 2.0 * k3 + k4;

    float newR = r + h * k.x / 6.0;
    float newTheta = clamp(theta + h * k.y / 6.0, 1e-6, PI - 1e-6);
    float newPhi = phi + h * k.z / 6.0;

    /*
     * Turning points. Motion is forbidden where R < 0 or Θ < 0, so a step landing
     * there has crossed a pericentre or a polar turning point. Flipping σ alone is
     * not enough: √max(R,0) = 0 at the forbidden point would freeze the ray there
     * forever. So the step is rejected, the sign flipped, and the retry taken in
     * the other direction with a smaller h.
     *
     * The tolerance is not cosmetic. Θ is *identically* zero for a ray confined to
     * a plane through the spin axis — which is what "aimed straight at the hole
     * from an inclined camera" means — and round-off makes it come out as −1e-12.
     * Without a tolerance those pixels jitter until the step budget runs out.
     */
    vec4 after = potentials(newR, newTheta, Lz, Q);
    float tolR = 1e-9 * (p.z * p.z + 1.0);
    float tolT = 1e-9 * (abs(Q) + a2() + 1.0);
    if (after.x < -tolR || after.y < -tolT) {
      if (++rejects > 32) {
        // Genuinely stuck: accept the clamped state and keep moving in r and φ.
        rejects = 0;
        hScale = 1.0;
      } else {
        if (after.x < -tolR) sr = -sr;
        if (after.y < -tolT) st = -st;
        hScale = max(0.02, hScale * 0.5);
        continue;
      }
    } else {
      rejects = 0;
    }
    hScale = min(1.0, hScale * 1.25);

    r = newR;
    theta = newTheta;
    phi = newPhi;

    // Inside the horizon: this pixel is black, and permanently so.
    if (r < rH + 0.005) {
      captured = true;
      break;
    }

    // Equatorial-plane crossing → one sample of the accretion disk.
    float nowCos = cos(theta);
    if (uShowDisk > 0.5 && prevCos * nowCos < 0.0) {
      float f = prevCos / (prevCos - nowCos);
      float rc = prevR + (r - prevR) * f;
      if (rc > uDiskInner && rc < uDiskOuter) {
        float op;
        vec3 emit = diskEmission(rc, prevPhi + (phi - prevPhi) * f, Lz, op);
        colour += transmittance * emit;
        transmittance *= exp(-op);
      }
    }

    if (r > uEscapeR) break;
  }

  // A captured ray never reaches the sky: whatever is behind the hole stays hidden.
  if (captured) return colour;

  vec3 outDir = escapeDirection(r, theta, phi, Lz, Q, sr, st);
  if (uShowStars > 0.5) colour += transmittance * starField(outDir);
  return colour;
}

void main() {
  // Screen-space ray: vScreen is already in −1..1 with x scaled by the aspect.
  vec2 s = vScreen;
  s.x *= uAspect;
  vec3 dir = normalize(uCamForward + uCamRight * s.x * uFovScale + uCamUp * s.y * uFovScale);

  vec3 colour = trace(uCamPos, dir) * uExposure;

  // A degenerate ray near the spin axis can produce NaN; kill it rather than the frame.
  if (!(max(colour.r, max(colour.g, colour.b)) >= 0.0)) colour = vec3(0.0);

  gl_FragColor = vec4(colour, 1.0);
}
`;




