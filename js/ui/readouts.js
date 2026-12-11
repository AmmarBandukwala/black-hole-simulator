/**
 * readouts.js — the numbers panel.
 * ---------------------------------------------------------------------------
 * Everything shown here is computed by js/physics from the constants; nothing is
 * typed in by hand. Rows are created once and only their text nodes are updated,
 * so refreshing the panel costs effectively nothing per change.
 *
 * The panel is deliberately opinionated about units: kilometres and AU for
 * lengths, eV and nm for the spectrum, years for evaporation times. Physicists
 * write these in geometrized units; nobody reads them that way.
 */

import { G, C, M_SUN, YEAR } from '../core/constants.js';
import { length, duration, temperature, power, trim, sci, sciCompact, percent } from '../core/format.js';

/** Gravitational radius GM/c² in metres — the bridge between M units and SI. */
function rg(d) {
  return (G * d.massKg) / (C * C);
}

/** Pick a human unit for a wavelength, and say which band it lands in. */
function wavelengthLabel(metres) {
  if (!Number.isFinite(metres)) return '—';
  if (metres < 1e-11) return `${sci(metres * 1e10, 2, 'pm')} γ-ray`;
  if (metres < 4e-9) return `${sci(metres * 1e10, 2, 'pm')} X-ray`;
  if (metres < 4e-7) return `${trim(metres * 1e9, 1)} nm UV`;
  if (metres < 7.5e-7) return `${trim(metres * 1e9, 0)} nm visible`;
  if (metres < 1e-3) return `${trim(metres * 1e6, 1)} µm IR`;
  return `${sci(metres, 2, 'm')}`;
}

/** Area in a sensible unit, including "how many Earths" for the enormous ones. */
function areaLabel(m2) {
  const earth = 5.1e14; // m²
  if (m2 < earth) return `${sci(m2, 2, 'm²')}`;
  if (m2 < 1e30) return `${trim(m2 / earth, 2)} × Earth surface`;
  return `${sci(m2, 2, 'm²')}`;
}

/** Row definitions: a label plus a formatter taking the derived snapshot. */
const GROUPS = [
  {
    title: 'Object',
    rows: [
      { key: 'mass', label: 'Mass', hi: true, fmt: (d) => sciCompact(d.massKg / M_SUN, 3, 'M☉') },
      { key: 'rH', label: 'Horizon radius', fmt: (d) => length(d.geometry.rHorizon * rg(d)) },
      { key: 'dH', label: 'Horizon diameter', fmt: (d) => length(2 * d.geometry.rHorizon * rg(d)) },
      { key: 'ergo', label: 'Ergosphere (eq.)', fmt: (d) => `${trim(d.geometry.rErgosphereEquator, 3)} M` },
      { key: 'spin', label: 'Spin a*', fmt: (d) => d.a.toFixed(3) },
    ],
  },
  {
    title: 'Shadow & photon orbits',
    rows: [
      {
        key: 'shadow', label: 'Shadow diameter', hi: true,
        fmt: (d) => (d.shadow ? `${trim(d.shadow.horizontalDiameter, 3)} M` : 'measuring…'),
      },
      {
        key: 'shadowV', label: '— vertical',
        fmt: (d) => (d.shadow ? `${trim(d.shadow.verticalDiameter, 3)} M` : '—'),
      },
      {
        key: 'shadowOff', label: '— centre offset',
        fmt: (d) => (d.shadow ? `${d.shadow.centreOffset >= 0 ? '+' : ''}${trim(d.shadow.centreOffset, 3)} M` : '—'),
      },
      {
        key: 'shadowKm', label: '— in space',
        fmt: (d) => (d.shadow ? length(d.shadow.horizontalDiameter * rg(d)) : '—'),
      },
      {
        key: 'shadowRef', label: 'Schwarzschild ref.',
        fmt: (d) => `${trim(2 * d.geometry.shadowReference, 3)} M`,
      },
      {
        key: 'photon', label: 'Photon orbits ±',
        fmt: (d) => `${trim(d.geometry.rPhotonPrograde, 2)} / ${trim(d.geometry.rPhotonRetrograde, 2)} M`,
      },
      { key: 'isco', label: 'ISCO', fmt: (d) => `${trim(d.geometry.rIsco, 3)} M` },
    ],
  },
  {
    title: 'Accretion disk',
    rows: [
      { key: 'din', label: 'Inner edge', fmt: (d) => `${trim(d.diskInner, 2)} M` },
      { key: 'tpk', label: 'Peak temperature', hi: true, fmt: (d) => temperature(d.disk.tPeak) },
      { key: 'wl', label: 'Peak wavelength', fmt: (d) => wavelengthLabel(d.disk.wienPeak) },
      { key: 'ev', label: 'Photon energy', fmt: (d) => `${sciCompact(d.disk.peakEnergyEv, 2, 'eV')}` },
      {
        key: 'lum', label: 'Luminosity',
        fmt: (d) => `${sciCompact(d.disk.luminosity / 3.828e26, 2, 'L☉')} (${power(d.disk.luminosity, 2)})`,
      },
      { key: 'edd', label: 'Eddington ratio', fmt: (d) => sciCompact(d.disk.eddingtonRatio, 2) },
      { key: 'mdot', label: 'Accretion rate', fmt: (d) => `${sciCompact((d.mdot * YEAR) / M_SUN, 2, 'M☉/yr')}` },
      { key: 'eta', label: 'Efficiency η', hi: true, fmt: (d) => percent(d.geometry.efficiency, 2) },
      { key: 'per', label: 'Period at ISCO', fmt: (d) => duration(d.disk.periodAtIn) },
    ],
  },
  {
    title: 'Spacetime & time',
    rows: [
      {
        key: 'lapseIsco', label: 'dτ/dt at ISCO',
        fmt: (d) => (Number.isFinite(d.geometry.lapseAtIsco) ? d.geometry.lapseAtIsco.toFixed(4) : 'inside ergosphere'),
      },
      {
        key: 'lapse3', label: 'dτ/dt at 3 r₊',
        fmt: (d) => (Number.isFinite(d.geometry.lapseAt3Horizon) ? d.geometry.lapseAt3Horizon.toFixed(4) : 'inside ergosphere'),
      },
      {
        key: 'omegaLT', label: 'Frame dragging',
        fmt: (d) => sciCompact((d.geometry.frameDraggingAtIsco * C) / rg(d), 3, 'rad/s'),
      },
      {
        key: 'omegaK', label: 'Orbital Ω at ISCO',
        fmt: (d) => sciCompact((d.geometry.omegaAtIsco * C) / rg(d), 3, 'rad/s'),
      },
    ],
  },
  {
    title: 'Quantum · Hawking radiation',
    rows: [
      { key: 'tH', label: 'Hawking temperature', hi: true, fmt: (d) => temperature(d.quantum.temperature) },
      { key: 'pH', label: 'Radiated power', fmt: (d) => power(d.quantum.luminosity, 2) },
      { key: 'tau', label: 'Evaporation time', fmt: (d) => duration(d.quantum.lifetime) },
      { key: 'ent', label: 'Bekenstein–Hawking S', fmt: (d) => sciCompact(d.quantum.entropyInBoltzmann, 2, 'k_B') },
      { key: 'area', label: 'Horizon area', fmt: (d) => areaLabel(d.quantum.area) },
      { key: 'kappa', label: 'Surface gravity', fmt: (d) => sciCompact(d.quantum.surfaceGravity, 2, 'm/s²') },
      {
        key: 'ratio', label: 'Disk ÷ Hawking',
        fmt: (d) => (d.quantum.temperature > 0 ? `×${sciCompact(d.disk.tPeak / d.quantum.temperature, 1)}` : '—'),
      },
    ],
  },
];

/**
 * Build the readout panel.
 * @param {HTMLElement} container
 * @returns {{update: (derived: object, notes?: string) => void}}
 */
export function buildReadouts(container) {
  const cells = new Map();

  for (const group of GROUPS) {
    const section = document.createElement('div');
    section.className = 'ro-group';

    const head = document.createElement('h2');
    head.className = 'ro-head';
    head.textContent = group.title;
    section.append(head);

    for (const row of group.rows) {
      const line = document.createElement('div');
      line.className = row.hi ? 'ro ro--hi' : 'ro';

      const k = document.createElement('span');
      k.className = 'ro__k';
      k.textContent = row.label;

      const v = document.createElement('span');
      v.className = 'ro__v';
      v.textContent = '—';

      line.append(k, v);
      section.append(line);
      cells.set(row.key, { el: v, fmt: row.fmt });
    }

    container.append(section);
  }

  const notes = document.createElement('p');
  notes.className = 'note';
  container.append(notes);

  return {
    /**
     * @param {object} derived snapshot returned by derive()
     * @param {string} [notesText] commentary for the selected preset
     */
    update(derived, notesText) {
      for (const { el, fmt } of cells.values()) {
        let text = '—';
        try {
          text = fmt(derived);
        } catch {
          text = '—';
        }
        el.textContent = text;
      }
      if (notesText !== undefined) notes.textContent = notesText;
    },
  };
}

