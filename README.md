# Black Hole Simulator

A real-time visualisation of a rotating (Kerr) black hole, built by integrating the
actual equations of motion for light in curved spacetime. There is no lensing filter,
no baked distortion and no fake colour gradient: every pixel is the outcome of a null
geodesic solved per frame, and every disk colour comes from Planck's law integrated
against the measured response of the human eye.

![Screenshot](screenshot.png)

```bash
node serve.js        # or: npm start  →  http://localhost:8007
npm test             # 29 physics regression tests
```

No build step, no package install. The only dependency is `three.js`, vendored in
`vendor/` so the whole thing runs offline.

---

## How the physics works

**Light follows null geodesics of the Kerr metric.** Kerr spacetime is integrable:
energy `E`, axial angular momentum `L_z` and the Carter constant `Q` are all
conserved, which reduces the geodesic equation to first-order equations with
separable radial and polar potentials,

```
Σ² ṙ²  = R(r) = P² − Δ[Q + (L_z − aE)²]
Σ² θ̇²  = Θ(θ) = Q − cos²θ[L_z²/sin²θ − a²]
```

where `P = E(r² + a²) − aL_z` and `Δ = r² − 2Mr + a²`. Motion is allowed only where
`R ≥ 0` and `Θ ≥ 0`, and that single inequality is what carves the shadow out of the
sky. These are integrated with adaptive RK4 — once per pixel, on the GPU.

**The disk is a Novikov–Thorne thin disk.** `T⁴ ∝ r⁻³(1 − √(r_in/r))`, starting at the
innermost stable circular orbit. Each equatorial crossing of a ray is shifted by the
exact relativistic factor

```
g = E / [uᵗ(E − ΩL_z)]
```

which contains gravitational redshift and orbital Doppler boost in one expression.
Brightness goes as `g⁴` (Stefan–Boltzmann applied to the *observed* temperature),
which is why the approaching side of the disk is dramatically brighter than the
receding one — a predicted asymmetry, not an art direction choice.

**Colour is quantum mechanics.** Planck's law gives the spectral radiance of a
blackbody; the CIE 1931 colour-matching functions — the measured average response of
the human retina — turn that spectrum into tristimulus values, and the sRGB matrix
turns those into display primaries. The result is baked into a lookup table at
start-up and sampled by the shader at the *redshifted* temperature, so a blueshifted
patch of disk is both brighter and bluer.

**The quantum side of the hole itself** is computed and displayed but not drawn:
Hawking temperature `T = ℏκ/2πck_B`, Bekenstein–Hawking entropy `S = k_B c³A/4Gℏ`,
and the evaporation lifetime `τ ∝ M³`. For any astrophysical mass the Hawking
temperature is around 10⁻⁸ K — some fifteen orders of magnitude colder than the disk
surrounding it, which is exactly why it has never been observed.

---

## Layout

```
index.html                      markup, import map, About sheet
styles/main.css                 the entire interface styling
serve.js                        zero-dependency static server (ES modules need http)
vendor/three.module.js          the one dependency

js/core/
  constants.js                  SI constants, derived scales, unit conversions
  mathUtils.js                  clamp, lerp, RK4 step, root finding
  format.js                     human-readable numbers: 4.1 AU, 2.1e67 yr, 1.4 keV

js/physics/                     pure functions, no rendering, no DOM — all unit tested
  kerr.js                       metric, horizons, ergosphere, ISCO, photon orbits,
                                redshift, frame dragging, Cartesian ↔ Boyer–Lindquist
  geodesics.js                  Carter's equations, adaptive RK4 photon tracer,
                                numerical shadow measurement, light deflection
  accretion.js                  Eddington limit, thin-disk temperature and luminosity
  quantum.js                    Hawking temperature, entropy, lifetime, Unruh effect
  radiation.js                  Planck's law → CIE XYZ → sRGB, blackbody LUT builder
  cie1931.js                    the standard-observer colour-matching table

js/render/
  orbitCamera.js                spherical camera with damping, mouse + touch
  blackHoleRenderer.js          the geodesic pass into a float HDR target
  postfx.js                     bright pass, separable blur, ACES tone map
  shaders/blackhole.glsl.js     the ray tracer, in GLSL
  shaders/postfx.glsl.js        the post chain, in GLSL

js/app/state.js                 the state object, presets, and derive()
js/ui/                          control panel, slider schema, readouts, HUD
js/tests/physics.test.js        29 regression tests against known results
```

Two files implement the same physics twice: `js/physics/geodesics.js` on the CPU and
`js/render/shaders/blackhole.glsl.js` on the GPU. That is deliberate. The GPU version
draws; the CPU version measures — which is how the shadow diameter in the readout is
*measured* with the same integrator rather than quoted from a formula, and how the
tests can check the physics at all.

## Units

Two systems, kept strictly apart.

- **Geometrized, `M = 1`.** Everything the renderer touches. The gravitational radius
  `GM/c²` is the unit of length and `GM/c³` the unit of time, so `c = G = 1` and the
  horizon of a non-spinning hole sits at `r = 2`. Mass drops out of the picture
  entirely: a 10 M☉ hole and a 10⁹ M☉ hole look identical, differing only in scale
  and in the clock rate of their evolution.
- **SI.** Everything displayed. Conversions happen on the way out, in
  `js/core/format.js`.

The spin axis is `+Y` and the disk lives in the `y = 0` plane. Boyer–Lindquist azimuth
is defined as `φ = atan2(−z, x)`, which makes the `(r̂, θ̂, φ̂)` triad right-handed —
Carter's equations assume that handedness, and the opposite convention would silently
flip the sign of every frame-dragging term.

## Things this does not model

Being honest about the emission model matters, because the geometry is exact:

- A thin, optically thick Shakura–Sunyaev disk describes a bright quasar well and
  M87* poorly: that flow is radiatively inefficient and advection-dominated, so the
  colours shown for it are indicative rather than predictive.
- Radiative transfer, magnetic fields, disk self-gravity, jets, and the back-reaction
  of accretion onto the geometry are all absent.
- Multiple scattering between disk surface elements is not computed; each crossing is
  sampled once and attenuated by a scalar optical depth.
- Hawking radiation is far too faint to draw at any astrophysical mass.
- The star field is procedural, not a real catalogue.

What *is* exact: the Kerr geometry, the geodesic integration, the relativistic
redshift factor, and the mapping from temperature to perceived colour.

## Things worth trying

- Switch **Curved spacetime** off. The ring, the arc overhead and the brightness
  asymmetry all vanish at once: that is general relativity, isolated in one toggle.
- Sweep **Spin a\*** from 0 to 0.998 and watch the shadow shrink, turn D-shaped, and
  slide sideways as frame dragging takes hold.
- Go edge-on. The far side of the disk lens into a complete arc above the hole — the
  "Gargantua" preset is set up to show it.
- Set the mass to 10¹² kg (the primordial preset) and compare the Hawking temperature
  with the disk temperature in the left panel.
