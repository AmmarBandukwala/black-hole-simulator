/**
 * postfx.js — bright pass, blur, tone map.
 * ---------------------------------------------------------------------------
 * A tiny, dependency-free post stack (three's EffectComposer is an addon we do
 * not need): two quarter/eighth-scale buffers, ping-ponged through a separable
 * Gaussian, then composited with ACES.
 *
 * Why bloom matters physically rather than cosmetically: the geodesic pass writes
 * true relative radiance, so the photon ring really is thousands of times brighter
 * than the outer disk. Diffacting that highlight over the lens is what makes the
 * image read as a photograph of a bright object instead of a flat gradient.
 */

import * as THREE from 'three';
import {
  QUAD_VERTEX,
  BRIGHT_FRAGMENT,
  BLUR_FRAGMENT,
  COMPOSITE_FRAGMENT,
} from './shaders/postfx.glsl.js';

/** Bloom buffers are this fraction of the full resolution. */
const BLOOM_DIVISOR = 4;

function makeTarget(width, height) {
  const t = new THREE.WebGLRenderTarget(Math.max(2, width), Math.max(2, height), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
  t.texture.colorSpace = THREE.NoColorSpace;
  return t;
}

export class PostFX {
  /** @param {THREE.WebGLRenderer} renderer */
  constructor(renderer) {
    this.renderer = renderer;

    this.brightMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERTEX,
      fragmentShader: BRIGHT_FRAGMENT,
      uniforms: {
        tSource: { value: null },
        uThreshold: { value: 1.0 },
        uKnee: { value: 0.6 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.blurMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERTEX,
      fragmentShader: BLUR_FRAGMENT,
      uniforms: {
        tSource: { value: null },
        uDirection: { value: new THREE.Vector2(0, 0) },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.compositeMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uBloomStrength: { value: 0.55 },
        uVignette: { value: 0.42 },
        uSaturation: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.scene = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.camera = new THREE.Camera();

    this.bloomA = makeTarget(2, 2);
    this.bloomB = makeTarget(2, 2);
    this.width = 2;
    this.height = 2;
  }

  setSize(width, height) {
    this.width = Math.max(2, Math.floor(width));
    this.height = Math.max(2, Math.floor(height));
    const bw = Math.floor(this.width / BLOOM_DIVISOR);
    const bh = Math.floor(this.height / BLOOM_DIVISOR);
    this.bloomA.setSize(bw, bh);
    this.bloomB.setSize(bw, bh);
  }

  /** Draw the shared fullscreen quad with one material into one target. */
  _pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Full post chain.
   * @param {THREE.Texture} sceneTexture HDR radiance from the geodesic pass
   * @param {THREE.WebGLRenderTarget|null} output null draws to the canvas
   * @param {object} [grade] { bloomStrength, bloomThreshold, vignette, saturation }
   */
  render(sceneTexture, output = null, grade = {}) {
    const {
      bloomStrength = this.compositeMaterial.uniforms.uBloomStrength.value,
      bloomThreshold = this.brightMaterial.uniforms.uThreshold.value,
      vignette = this.compositeMaterial.uniforms.uVignette.value,
      saturation = this.compositeMaterial.uniforms.uSaturation.value,
    } = grade;

    this.renderer.setClearColor(0x000000, 1);

    // 1 — isolate the highlights and downsample.
    this.brightMaterial.uniforms.tSource.value = sceneTexture;
    this.brightMaterial.uniforms.uThreshold.value = bloomThreshold;
    this._pass(this.brightMaterial, this.bloomA);

    // 2 — two rounds of separable blur, the second at double radius, which is a
    //     cheap stand-in for a wide Gaussian kernel.
    const texelX = 1 / this.bloomA.width;
    const texelY = 1 / this.bloomA.height;
    const blur = this.blurMaterial;

    for (const radius of [1, 2.4]) {
      blur.uniforms.tSource.value = this.bloomA.texture;
      blur.uniforms.uDirection.value.set(texelX * radius, 0);
      this._pass(blur, this.bloomB);

      blur.uniforms.tSource.value = this.bloomB.texture;
      blur.uniforms.uDirection.value.set(0, texelY * radius);
      this._pass(blur, this.bloomA);
    }

    // 3 — composite, tone map and encode.
    const c = this.compositeMaterial.uniforms;
    c.tScene.value = sceneTexture;
    c.tBloom.value = this.bloomA.texture;
    c.uBloomStrength.value = bloomStrength;
    c.uVignette.value = vignette;
    c.uSaturation.value = saturation;
    this._pass(this.compositeMaterial, output);
    this.renderer.setRenderTarget(null);
  }

  dispose() {
    this.bloomA.dispose();
    this.bloomB.dispose();
    this.brightMaterial.dispose();
    this.blurMaterial.dispose();
    this.compositeMaterial.dispose();
    this.quad.geometry.dispose();
  }
}
