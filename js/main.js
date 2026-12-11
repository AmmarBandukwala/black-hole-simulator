/**
 * main.js — start-up and the frame loop.
 * ---------------------------------------------------------------------------
 * The only file that knows about all the others. It keeps three things in step:
 *
 *   state    what the user asked for                 (js/app/state.js)
 *   physics  derived quantities, recomputed on change (derive())
 *   pixels   one geodesic pass plus the post chain    (js/render/*)
 *
 * Two deliberate performance decisions:
 *   1. derive() is NOT called per frame. It runs when a control changes, and the
 *      expensive numerical shadow measurement only once things have settled.
 *   2. While the camera is being dragged the render buffer shrinks and the step
 *      budget drops, then eases back up. Interaction stays fluid and the image you
 *      end up looking at is still the full-quality one.
 */

import * as THREE from 'three';

import { state, derive, applyPreset, PRESETS } from './app/state.js';
import { OrbitCamera } from './render/orbitCamera.js';
import { BlackHoleRenderer } from './render/blackHoleRenderer.js';
import { PostFX } from './render/postfx.js';
import { buildPanel } from './ui/controlPanel.js';
import { controlSchema } from './ui/schema.js';
import { buildReadouts } from './ui/readouts.js';
import { buildPresetBar, buildStats, wireHelpDialog, wirePanelToggle } from './ui/hud.js';
import { iscoRadius, horizonRadius } from './physics/kerr.js';

const $ = (id) => document.getElementById(id);
const boot = $('boot');
const bootStatus = $('boot-status');

/** Show a readable failure instead of a black screen and a console message. */
function fail(message, err) {
  console.error(err || message);
  boot.classList.add('boot--error');
  boot.classList.remove('boot--done');
  bootStatus.textContent = message;
}

/** Controls whose change alters derived physics rather than just uniforms. */
const NEEDS_PHYSICS = new Set([
  'massSolar', 'spin', 'mdotEddington', 'diskInnerMultiple', 'diskOuter', 'quality', 'lensing',
]);

function bootUp() {
  const canvas = $('viewport');

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // each pixel is already a single sample; MSAA would do nothing
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
    depth: false,
  });
  // The composite pass does its own sRGB encode, so three must not touch the values.
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;

  const supportsFloatTargets =
    renderer.capabilities.isWebGL2 || !!renderer.extensions.get('EXT_color_buffer_float');
  if (!supportsFloatTargets) {
    fail('This simulator needs WebGL 2 with floating-point render targets. Please try a current version of Chrome, Firefox or Safari.');
    return;
  }

  const camera = new OrbitCamera(canvas, {
    distance: state.distance,
    inclination: (state.inclinationDeg * Math.PI) / 180,
    azimuth: (state.azimuthDeg * Math.PI) / 180,
    fov: state.fov,
  });

  const hole = new BlackHoleRenderer(renderer);
  const post = new PostFX(renderer);

  /* ── derived physics ────────────────────────────────────────────────────── */

  let currentNotes = PRESETS[0].notes;
  let derived = null;
  let shadowMeasured = false;

  /**
   * Recompute everything derived.
   * @param {string} [notes] replacement commentary
   * @param {boolean} [withShadow] also bisect the shadow boundary (not free)
   */
  function refreshPhysics(notes, withShadow = false) {
    if (notes !== undefined) currentNotes = notes;
    derived = derive(state, {
      cameraPosition: camera.positionArray,
      measureShadow: withShadow,
    });
    readouts.update(derived, currentNotes);
  }

  /* ── UI ─────────────────────────────────────────────────────────────────── */

  const readouts = buildReadouts($('readouts'));
  const stats = buildStats($('telemetry'));

  /** A control changed: push it to the camera and/or recompute the physics. */
  function onControlChange(key) {
    if (key === 'distance') camera.setDistance(state.distance);
    if (key === 'inclinationDeg') camera.setInclination((state.inclinationDeg * Math.PI) / 180);
    if (key === 'azimuthDeg') camera.setAzimuth((state.azimuthDeg * Math.PI) / 180);
    if (key === 'fov') camera.setFov(state.fov);

    if (NEEDS_PHYSICS.has(key)) {
      shadowMeasured = false;
      refreshPhysics();
    }
    if (key === 'quality' || key === 'resolutionScale') resize();
  }

  const panel = buildPanel($('panel-scroll'), state, onControlChange, controlSchema());

  const presetBar = buildPresetBar($('presets'), PRESETS, (id) => {
    const preset = applyPreset(state, id);
    if (!preset) return;
    camera.setDistance(state.distance);
    camera.setInclination((state.inclinationDeg * Math.PI) / 180);
    camera.setAzimuth((state.azimuthDeg * Math.PI) / 180);
    camera.setFov(state.fov);
    panel.sync();
    shadowMeasured = false;
    refreshPhysics(preset.notes);
    resize();
  });

  const panelToggle = wirePanelToggle($('btn-panel'), [$('panel'), $('readouts')]);
  wireHelpDialog($('help'), $('btn-help'));

  $('btn-reset').addEventListener('click', resetView);

  /** Restore the default framing without touching the physics. */
  function resetView() {
    state.distance = 44;
    state.inclinationDeg = 82;
    state.fov = 40;
    camera.setDistance(44);
    camera.setInclination((82 * Math.PI) / 180);
    camera.setFov(40);
    panel.sync();
  }

  /* ── keyboard shortcuts ─────────────────────────────────────────────────── */

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || $('help').open) return;
    const key = e.key.toLowerCase();
    if (key === 'h') panelToggle.apply();
    else if (key === 'p') {
      state.paused = !state.paused;
      panel.sync();
    } else if (key === 'l') {
      state.lensing = !state.lensing;
      panel.sync();
      refreshPhysics();
    } else if (key === 'd') {
      state.showDisk = !state.showDisk;
      panel.sync();
    } else if (key === 'r') resetView();
  });

  /* ── sizing ─────────────────────────────────────────────────────────────── */

  let bufferWidth = 2;
  let bufferHeight = 2;
  let interactive = false; // true while the pointer is orbiting

  /**
   * Match the canvas to the window.
   *
   * The geodesic pass renders into a buffer scaled by `state.resolutionScale` and
   * the composite pass upsamples it. That is the single biggest quality/performance
   * lever available, because cost is linear in pixels and each pixel costs hundreds
   * of arithmetic operations rather than the handful a normal renderer spends.
   */
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(2, Math.floor(canvas.clientHeight * dpr));

    renderer.setPixelRatio(1); // the buffer size is managed here, not by three
    renderer.setSize(w, h, false);

    const scale = interactive ? Math.min(state.resolutionScale, 0.55) : state.resolutionScale;
    bufferWidth = Math.max(2, Math.floor(w * scale));
    bufferHeight = Math.max(2, Math.floor(h * scale));

    hole.setSize(bufferWidth, bufferHeight);
    post.setSize(w, h);
  }

  window.addEventListener('resize', resize);

  /* ── frame loop ─────────────────────────────────────────────────────────── */

  let last = performance.now();
  let simulatedTime = 0; // M of Boyer–Lindquist coordinate time
  let fpsAverage = 60;
  let quietFor = 0; // seconds the camera has been still
  let statsClock = 0; // wall-clock cadence for the telemetry strip

  // Dropping the buffer size the moment a drag starts is what keeps orbiting fluid.
  camera.onDragStart = () => {
    if (!interactive) {
      interactive = true;
      resize();
    }
  };

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    fpsAverage += (1 / Math.max(dt, 1e-4) - fpsAverage) * 0.08;

    const wasDragging = camera.dragging;
    camera.update(dt);

    if (interactive && !wasDragging) {
      interactive = false;
      resize(); // back to full resolution once the pointer is released
    }

    // The disk's own clock: its turbulence shears at the local Keplerian rate.
    if (!state.paused) simulatedTime += dt * state.timeScale;

    /*
     * Measuring the shadow means bisecting capture/escape boundaries with the CPU
     * integrator — a few thousand ray traces. Only worth doing once the camera has
     * stopped moving, which is what `quietFor` tracks.
     */
    const settled = !camera.dragging && Math.abs(camera.targetDistance - camera.distance) < 0.05;
    quietFor = settled ? quietFor + dt : 0;
    if (quietFor > 0.7 && !shadowMeasured) {
      shadowMeasured = true;
      refreshPhysics(undefined, true);
    }

    pushUniforms();
    hole.render();
    post.render(hole.target.texture, null, {
      bloomStrength: state.bloom,
      bloomThreshold: state.bloomThreshold,
    });

    // Telemetry on a wall-clock cadence rather than a frame count: on slow
    // hardware twelve frames can take half a minute, which makes a control change
    // look like it had no effect.
    statsClock += dt;
    if (statsClock > 0.25) {
      statsClock = 0;
      stats.update({
        fps: fpsAverage,
        rays: bufferWidth * bufferHeight,
        steps: state.maxSteps,
        width: bufferWidth,
        height: bufferHeight,
        rHorizon: derived ? derived.geometry.rHorizon : horizonRadius(state.spin),
        inclination: (camera.inclination * 180) / Math.PI,
        distance: camera.distance,
        simulatedTime,
      });
    }

    requestAnimationFrame(frame);
  }

  /** Copy state into shader uniforms — the only per-frame CPU work here. */
  function pushUniforms() {
    const u = hole.uniforms;

    hole.setVector('uCamPos', camera.position);
    hole.setVector('uCamRight', camera.right);
    hole.setVector('uCamUp', camera.up);
    hole.setVector('uCamForward', camera.forward);
    u.uFovScale.value = camera.fovScale;

    u.uSpin.value = state.spin;
    u.uLensing.value = state.lensing ? 1 : 0;
    u.uMaxSteps.value = state.maxSteps;
    u.uStepSize.value = state.stepSize;
    u.uAngleTol.value = state.angleTol;
    u.uEscapeR.value = state.escapeRadius;

    // A real thin disk ends at the ISCO; the slider only ever pushes it outward.
    const rIsco = iscoRadius(state.spin);
    u.uDiskInner.value = Math.max(rIsco * state.diskInnerMultiple, horizonRadius(state.spin) * 1.05);
    u.uDiskOuter.value = Math.max(u.uDiskInner.value * 1.2, state.diskOuter);
    u.uShowDisk.value = state.showDisk ? 1 : 0;
    u.uTempPeak.value = derived && derived.disk.tPeak > 0 ? derived.disk.tPeak : 8000;
    u.uDiskBrightness.value = state.diskBrightness;
    u.uDiskOpacity.value = state.diskOpacity;
    u.uTurbulence.value = state.turbulence;
    u.uDiskTime.value = simulatedTime;

    u.uShowStars.value = state.showStars ? 1 : 0;
    u.uStarBrightness.value = state.starBrightness;
    u.uExposure.value = state.exposure;
  }

  /* ── go ─────────────────────────────────────────────────────────────────── */

  presetBar.setActive(null);
  resize();
  refreshPhysics(
    'Pick a preset above or push the sliders. Everything on the left is computed from ' +
      'the same constants the renderer integrates with, so the numbers always agree with the image.'
  );

  requestAnimationFrame(frame);

  // Give the first frame time to actually paint before the overlay fades away.
  setTimeout(() => boot.classList.add('boot--done'), 500);

  window.addEventListener('error', (e) => fail(`Startup failed: ${e.message}`, e.error));
}

try {
  bootUp();
} catch (err) {
  fail(`Startup failed: ${err.message}`, err);
}
