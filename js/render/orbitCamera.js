/**
 * orbitCamera.js — a hand-rolled orbit camera in the physics frame.
 * ---------------------------------------------------------------------------
 * three.js ships OrbitControls as an addon; pulling it in would mean a second
 * module fetch for something that is 150 lines of spherical coordinates, and it
 * would also fight the conventions this simulator needs:
 *
 *   • the spin axis is +Y and the camera orbits the *origin* (the singularity),
 *     not an arbitrary target,
 *   • inclination is measured from the spin axis, because that is the angle the
 *     physics readouts and Bardeen's shadow formulas are written in,
 *   • the camera basis is handed to a fragment shader, not to a scene graph.
 *
 * So: yaw / inclination / distance with critically damped smoothing, mouse drag,
 * wheel zoom, touch drag and pinch. No dependencies.
 */

import { clamp } from '../core/mathUtils.js';

/** Never let the camera sit exactly on the spin axis: Boyer–Lindquist coordinates
 *  are singular at the poles and the image degenerates there. */
const MIN_INCLINATION = 1.5 * (Math.PI / 180);
const MAX_INCLINATION = Math.PI - MIN_INCLINATION;

export class OrbitCamera {
  /**
   * @param {HTMLElement} domElement element receiving pointer/wheel events
   * @param {object} [initial] { distance, inclination, azimuth, fov } in M and radians
   */
  constructor(domElement, initial = {}) {
    this.domElement = domElement;

    // What the user asked for, and the smoothed values actually used.
    this.targetDistance = initial.distance ?? 42;
    this.targetInclination = initial.inclination ?? (78 * Math.PI) / 180;
    this.targetAzimuth = initial.azimuth ?? 0.6 * Math.PI;

    this.distance = this.targetDistance;
    this.inclination = this.targetInclination;
    this.azimuth = this.targetAzimuth;

    this.minDistance = 3.2;
    this.maxDistance = 400;
    this.fov = initial.fov ?? 42; // vertical degrees
    this.rotateSpeed = 0.005;
    this.zoomSpeed = 0.0016;
    this.damping = 12; // larger = snappier

    this.position = [0, 0, 0];
    this.right = [1, 0, 0];
    this.up = [0, 1, 0];
    this.forward = [0, 0, -1];

    this._pointers = new Map();
    this.dragging = false;
    this.onDragStart = null;

    this._bind();
    this.update(0);
  }

  _bind() {
    const el = this.domElement;

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragging = true;
      el.classList.add('dragging');
      this.onDragStart?.();
    });

    el.addEventListener('pointermove', (e) => {
      const prev = this._pointers.get(e.pointerId);
      if (!prev) return;

      // Two fingers: pinch-zoom by tracking the gap between them.
      if (this._pointers.size === 2) {
        const ids = [...this._pointers.keys()];
        const other = this._pointers.get(ids.find((i) => i !== e.pointerId));
        const prevGap = Math.hypot(prev.x - other.x, prev.y - other.y);
        this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const gap = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (prevGap > 0 && gap > 0) this.setDistance((this.distance * prevGap) / gap);
        return;
      }

      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.orbit(dx * this.rotateSpeed, dy * this.rotateSpeed);
    });

    const release = (e) => {
      this._pointers.delete(e.pointerId);
      if (this._pointers.size === 0) {
        this.dragging = false;
        el.classList.remove('dragging');
      }
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);

    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.setDistance(this.distance * Math.exp(e.deltaY * this.zoomSpeed));
      },
      { passive: false }
    );
  }

  /** Add to azimuth and to inclination (radians from the spin axis). */
  orbit(dAzimuth, dInclination) {
    this.targetAzimuth += dAzimuth;
    this.targetInclination = clamp(
      this.targetInclination + dInclination,
      MIN_INCLINATION,
      MAX_INCLINATION
    );
  }

  setDistance(d) {
    this.targetDistance = clamp(d, this.minDistance, this.maxDistance);
  }

  setInclination(rad) {
    this.targetInclination = clamp(rad, MIN_INCLINATION, MAX_INCLINATION);
  }

  setAzimuth(rad) {
    this.targetAzimuth = rad;
  }

  setFov(degrees) {
    this.fov = clamp(degrees, 12, 100);
  }

  /**
   * Ease toward the targets and rebuild the position and orthonormal basis.
   * @param {number} dt seconds since the previous call
   */
  update(dt) {
    // Frame-rate independent exponential smoothing.
    const k = 1 - Math.exp(-this.damping * Math.min(dt, 0.1));
    this.distance += (this.targetDistance - this.distance) * k;
    this.inclination += (this.targetInclination - this.inclination) * k;
    this.azimuth += (this.targetAzimuth - this.azimuth) * k;

    const si = Math.sin(this.inclination);
    const ci = Math.cos(this.inclination);
    const sa = Math.sin(this.azimuth);
    const ca = Math.cos(this.azimuth);

    // The −z matters: the physics frame's azimuth is atan2(−z, x), which is what
    // makes the Boyer–Lindquist triad right-handed (see js/physics/kerr.js).
    const p = [this.distance * si * ca, this.distance * ci, -this.distance * si * sa];
    this.position = p;

    const forward = normalize([-p[0], -p[1], -p[2]]);
    const upHint = Math.abs(forward[1]) > 0.999 ? [1, 0, 0] : [0, 1, 0];
    const right = normalize(cross(forward, upHint));

    this.forward = forward;
    this.right = right;
    this.up = cross(right, forward);
  }

  /** tan(fov/2) — the factor the shader multiplies screen coordinates by. */
  get fovScale() {
    return Math.tan((this.fov * Math.PI) / 360);
  }

  /** Cartesian position, for the CPU-side shadow measurement. */
  get positionArray() {
    return this.position;
  }
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

