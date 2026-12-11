/**
 * blackHoleRenderer.js — the geodesic pass.
 * ---------------------------------------------------------------------------
 * Owns the shader that integrates one null geodesic per pixel and writes linear
 * HDR into a float render target. It deliberately does *not* draw to the canvas:
 * the image it produces is raw radiance, and js/render/postfx.js turns that into
 * something a display can show.
 *
 * Everything the shader needs arrives as a uniform, so a frame costs one draw
 * call. There is no scene graph here beyond a single fullscreen quad.
 */

import * as THREE from 'three';
import { BLACKHOLE_VERTEX, BLACKHOLE_FRAGMENT } from './shaders/blackhole.glsl.js';
import { buildBlackbodyLut } from '../physics/radiation.js';

/**
 * Pack the Planck-law colour table into a 1-D texture.
 * 8-bit RGBA is plenty (every entry is already normalised to 0…1) and, unlike a
 * float texture, linear filtering of it is guaranteed everywhere.
 */
function makeBlackbodyTexture(lut) {
  const bytes = new Uint8Array(lut.size * 4);
  for (let i = 0; i < lut.size; i++) {
    bytes[i * 4] = Math.round(lut.data[i * 4] * 255);
    bytes[i * 4 + 1] = Math.round(lut.data[i * 4 + 1] * 255);
    bytes[i * 4 + 2] = Math.round(lut.data[i * 4 + 2] * 255);
    bytes[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(bytes, lut.size, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace; // already linear, not sRGB-encoded
  tex.needsUpdate = true;
  return tex;
}

export class BlackHoleRenderer {
  /** @param {THREE.WebGLRenderer} renderer */
  constructor(renderer) {
    this.renderer = renderer;

    /** Temperature → colour table, built once at start-up (~10 ms). */
    this.lut = buildBlackbodyLut(256);
    this.blackbodyTexture = makeBlackbodyTexture(this.lut);

    this.uniforms = {
      // camera
      uCamPos: { value: new THREE.Vector3(0, 0, 42) },
      uCamRight: { value: new THREE.Vector3(1, 0, 0) },
      uCamUp: { value: new THREE.Vector3(0, 1, 0) },
      uCamForward: { value: new THREE.Vector3(0, 0, -1) },
      uFovScale: { value: 0.4 },
      uAspect: { value: 1 },

      // spacetime
      uSpin: { value: 0.0 },
      uLensing: { value: 1.0 },
      uMaxSteps: { value: 900 },
      uStepSize: { value: 0.1 },
      uAngleTol: { value: 0.05 },
      uEscapeR: { value: 160 },

      // disk
      uShowDisk: { value: 1 },
      uDiskInner: { value: 6 },
      uDiskOuter: { value: 40 },
      uTempPeak: { value: 8000 },
      uDiskBrightness: { value: 1 },
      uDiskOpacity: { value: 0.75 },
      uTurbulence: { value: 0.6 },
      uDiskTime: { value: 0 },

      // colour lookup
      uBlackbody: { value: this.blackbodyTexture },
      uLutLogMin: { value: this.lut.logMin },
      uLutLogMax: { value: this.lut.logMax },

      // sky and grade
      uShowStars: { value: 1 },
      uStarBrightness: { value: 1 },
      uExposure: { value: 1 },
    };

    this.material = new THREE.ShaderMaterial({
      vertexShader: BLACKHOLE_VERTEX,
      fragmentShader: BLACKHOLE_FRAGMENT,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
    });

    // A 2×2 plane already spans clip space, so the vertex stage is a no-op.
    this.scene = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.camera = new THREE.Camera(); // identity: positions are already in clip space

    // Linear HDR: the disk's inner edge can be 10⁴× brighter than the sky, and
    // tone mapping has to happen after the bloom, not before.
    this.target = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.target.texture.colorSpace = THREE.NoColorSpace;
  }

  /** @param {number} width @param {number} height render-buffer size in pixels */
  setSize(width, height) {
    this.target.setSize(Math.max(2, Math.floor(width)), Math.max(2, Math.floor(height)));
    this.uniforms.uAspect.value = width / height;
  }

  /** Copy an [x,y,z] array into a vec3 uniform. */
  setVector(name, v) {
    this.uniforms[name].value.set(v[0], v[1], v[2]);
  }

  /** Render one geodesic pass into the HDR target. */
  render() {
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
    this.blackbodyTexture.dispose();
  }
}
