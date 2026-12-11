/**
 * schema.js — what the control panel contains.
 * ---------------------------------------------------------------------------
 * Pure data: every entry names a field of `state`, its range, and how to display
 * it. `log: true` makes the slider perceptually linear, which matters when the
 * quantity spans 28 orders of magnitude (mass) or is simply more naturally
 * thought of multiplicatively (accretion rate, camera distance).
 */

import { si, sci, trim, percent } from '../core/format.js';
import { QUALITY_LEVELS } from '../app/state.js';

export function controlSchema() {
  return [
    {
      title: 'The object',
      controls: [
        {
          type: 'slider', key: 'massSolar', label: 'Mass', log: true,
          min: 1e-16, max: 1.5e10,
          format: (v) => (v >= 0.01 ? `${trim(v, 3)} M☉` : sci(v * 1.98847e30, 2, 'kg')),
          hint: 'Sets every length scale: the horizon radius is 2GM/c², so 10 M☉ means a 30 km horizon and M87* means one 38 billion km wide.',
        },
        {
          type: 'slider', key: 'spin', label: 'Spin a*', min: 0, max: 0.998, step: 0.001,
          format: (v) => v.toFixed(3),
          hint: 'Dimensionless angular momentum Jc/GM². As it rises the horizon shrinks, the ISCO moves inward, and the shadow goes D-shaped.',
        },
        {
          type: 'slider', key: 'mdotEddington', label: 'Accretion rate', log: true,
          min: 1e-7, max: 3,
          format: (v) => `${sci(v, 2)} L/L_Edd`,
          hint: 'Mass inflow as a fraction of the Eddington rate — the point where radiation pressure would blow the disk apart.',
        },
      ],
    },
    {
      title: 'Accretion disk',
      controls: [
        {
          type: 'slider', key: 'diskInnerMultiple', label: 'Inner edge', min: 0.6, max: 4, step: 0.01,
          format: (v) => `${trim(v, 2)} × r_ISCO`,
          hint: 'A real thin disk ends at the ISCO. Pull it outward to see how much of the light comes from the last few orbits.',
        },
        {
          type: 'slider', key: 'diskOuter', label: 'Outer radius', min: 8, max: 140, step: 1,
          format: (v) => `${trim(v, 0)} M`,
        },
        {
          type: 'slider', key: 'diskBrightness', label: 'Brightness', min: 0, max: 6, step: 0.01,
          format: (v) => v.toFixed(2),
          hint: 'Scales the Stefan–Boltzmann flux. The relative profile across the disk stays physical.',
        },
        {
          type: 'slider', key: 'diskOpacity', label: 'Optical depth', min: 0.02, max: 4, step: 0.01,
          format: (v) => `τ = ${v.toFixed(2)}`,
          hint: 'Absorption per crossing of the disk plane. Above ~1 the far side of the disk stops showing through.',
        },
        {
          type: 'slider', key: 'turbulence', label: 'Turbulence', min: 0, max: 1, step: 0.01,
          format: (v) => percent(v, 0),
          hint: 'Magneto-rotational turbulence, sheared at the local Keplerian rate so the inner disk visibly laps the outer.',
        },
        {
          type: 'slider', key: 'timeScale', label: 'Time flow', min: 0, max: 40, step: 0.1,
          format: (v) => `${trim(v, 1)} M/s`,
          hint: 'Coordinate time advanced per real second. One M is GM/c³ — 4.9 µs per solar mass.',
        },
      ],
    },
    {
      title: 'Camera',
      controls: [
        {
          type: 'slider', key: 'distance', label: 'Distance', log: true, min: 4, max: 400,
          format: (v) => `${trim(v, 1)} M`,
        },
        {
          type: 'slider', key: 'inclinationDeg', label: 'Inclination', min: 4, max: 176, step: 0.5,
          format: (v) => `${trim(v, 1)}°`,
          hint: 'Angle from the spin axis. 0° looks down the pole, 90° is edge-on — where the Doppler asymmetry is strongest.',
        },
        {
          type: 'slider', key: 'azimuthDeg', label: 'Azimuth', min: 0, max: 360, step: 0.5,
          format: (v) => `${trim(v, 1)}°`,
        },
        {
          type: 'slider', key: 'fov', label: 'Field of view', min: 14, max: 88, step: 0.5,
          format: (v) => `${trim(v, 0)}°`,
        },
      ],
    },
    {
      title: 'Integration & image',
      controls: [
        {
          type: 'segment', label: 'Quality', key: 'quality',
          options: [
            { label: 'Low', value: 'low', values: QUALITY_LEVELS.low },
            { label: 'Med', value: 'medium', values: QUALITY_LEVELS.medium },
            { label: 'High', value: 'high', values: QUALITY_LEVELS.high },
            { label: 'Ultra', value: 'ultra', values: QUALITY_LEVELS.ultra },
          ],

          hint: 'Runge–Kutta step budget and render scale. Every step is a slice of a real null geodesic.',
        },
        {
          type: 'slider', key: 'exposure', label: 'Exposure', min: 0.05, max: 6, step: 0.01,
          format: (v) => `${v.toFixed(2)}×`,
        },
        {
          type: 'slider', key: 'bloom', label: 'Bloom', min: 0, max: 1.6, step: 0.01,
          format: (v) => v.toFixed(2),
          hint: 'Lens scatter from the brightest parts of the image — the photon ring is genuinely thousands of times brighter than the outer disk.',
        },
        {
          type: 'slider', key: 'starBrightness', label: 'Star field', min: 0, max: 4, step: 0.01,
          format: (v) => v.toFixed(2),
        },
      ],
    },
    {
      title: 'Physics toggles',
      controls: [
        {
          type: 'toggle', key: 'lensing', label: 'Curved spacetime',
          hint: 'Switch off and rays travel in straight lines: no shadow ring, no lensed arc, no Doppler beaming. The single best way to see what general relativity is contributing.',
        },
        { type: 'toggle', key: 'showDisk', label: 'Accretion disk' },
        { type: 'toggle', key: 'showStars', label: 'Background stars' },
        { type: 'toggle', key: 'paused', label: 'Pause disk evolution' },
      ],
    },
  ];
}
