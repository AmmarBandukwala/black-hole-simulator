/**
 * format.js — turning physics numbers into strings a person can read.
 * ---------------------------------------------------------------------------
 * Black holes span ~40 orders of magnitude in mass and emit things measured in
 * 10⁻⁸ kelvin or 10⁶⁷ years, so plain `toFixed` is useless here. These helpers
 * pick sensible units and keep the readout column aligned.
 */

const SI_PREFIXES = [
  { exp: 24, sym: 'Y' }, { exp: 21, sym: 'Z' }, { exp: 18, sym: 'E' },
  { exp: 15, sym: 'P' }, { exp: 12, sym: 'T' }, { exp: 9, sym: 'G' },
  { exp: 6, sym: 'M' }, { exp: 3, sym: 'k' }, { exp: 0, sym: '' },
  { exp: -3, sym: 'm' }, { exp: -6, sym: 'µ' }, { exp: -9, sym: 'n' },
  { exp: -12, sym: 'p' }, { exp: -15, sym: 'f' }, { exp: -18, sym: 'a' },
  { exp: -21, sym: 'z' }, { exp: -24, sym: 'y' },
];

/**
 * Format with an SI prefix (e.g. 2.95e3 m → "2.953 km").
 * Falls back to scientific notation outside the prefix range.
 */
export function si(value, unit = '', digits = 3) {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return `0 ${unit}`.trim();

  const abs = Math.abs(value);
  const exp3 = Math.floor(Math.log10(abs) / 3) * 3;
  const prefix = SI_PREFIXES.find((p) => p.exp === exp3);

  if (!prefix) return sci(value, digits, unit);
  const scaled = value / 10 ** exp3;
  return `${trim(scaled, digits)} ${prefix.sym}${unit}`.trim();
}

/** Scientific notation with a thin space before the unit, e.g. "6.17e-8 K". */
export function sci(value, digits = 2, unit = '') {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return `0 ${unit}`.trim();
  const exp = Math.floor(Math.log10(Math.abs(value)));
  const mantissa = value / 10 ** exp;
  return `${mantissa.toFixed(digits)}e${exp} ${unit}`.trim();
}

/** Fixed digits with trailing zeros removed — keeps columns from flickering. */
export function trim(value, digits = 3) {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const d = abs >= 1000 ? 1 : abs >= 100 ? 2 : digits;
  return Number(value.toFixed(d)).toLocaleString('en-US', {
    maximumFractionDigits: d,
    minimumFractionDigits: 0,
  });
}

/**
 * Choose a length unit automatically: m / km / AU / light-years / parsecs.
 * Astronomers think in AU and ly for these scales, not in metres.
 */
import { AU, PARSEC, YEAR, C, M_SUN } from './constants.js';

const LIGHT_YEAR = C * YEAR; // m

export function length(meters, digits = 3) {
  const a = Math.abs(meters);
  if (a === 0) return '0 m';
  if (a < 1e-2) return sci(meters, 2, 'm');
  if (a < 1e3) return `${trim(meters, digits)} m`;
  if (a < 1e7) return si(meters, 'm', digits);
  if (a < 0.05 * AU) return `${trim(meters / 1000, digits)} km`;
  if (a < 0.2 * LIGHT_YEAR) return `${trim(meters / AU, digits)} AU`;
  if (a < 0.2 * PARSEC) return `${trim(meters / LIGHT_YEAR, digits)} ly`;
  return si(meters, 'pc', digits);
}

/** Choose a time unit automatically: ns … s … yr … Gyr. */
export function duration(seconds, digits = 3) {
  const a = Math.abs(seconds);
  if (a === 0) return '0 s';
  if (a < 1e-9) return sci(seconds, 2, 's');
  if (a < 1e-3) return si(seconds, 's', digits);
  if (a < 90) return `${trim(seconds, digits)} s`;
  if (a < 5500) return `${trim(seconds / 60, 2)} min`;
  if (a < 1.5e5) return `${trim(seconds / 3600, 2)} h`;
  if (a < 3e6) return `${trim(seconds / 86400, 2)} d`;
  if (a < 0.01 * YEAR * 1e3) return `${trim(seconds / YEAR, digits)} yr`;
  if (a < 1e6 * YEAR) return `${trim(seconds / 1e3 / YEAR, digits)} kyr`;
  if (a < 1e9 * YEAR) return `${trim(seconds / 1e6 / YEAR, digits)} Myr`;
  if (a < 1e12 * YEAR) return `${trim(seconds / 1e9 / YEAR, digits)} Gyr`;
  return sci(seconds / YEAR, 2, 'yr');
}

/** Temperature in kelvin, switching to scientific notation when extreme. */
export function temperature(kelvin, digits = 3) {
  const a = Math.abs(kelvin);
  if (a === 0) return '0 K';
  if (a < 0.01 || a >= 1e6) return sci(kelvin, 2, 'K');
  return `${trim(kelvin, digits)} K`;
}

/** Mass in solar masses (with a sub-solar fallback for hypothetical micro holes). */
export function mass(kg, digits = 3) {
  const solar = kg / M_SUN;
  if (solar >= 0.01) return `${trim(solar, digits)} M☉`;
  return `${sci(kg, 2, 'kg')}`;
}

/** Power in watts, SI-prefixed. */
export function power(watts, digits = 3) {
  return si(watts, 'W', digits);
}

/** A percentage from a 0..1 fraction. */
export function percent(fraction, digits = 2) {
  return `${trim(fraction * 100, digits)}%`;
}

/**
 * Compact "×10^n" for the big headline numbers, e.g. "1.2 × 10⁹ M☉".
 * Uses real superscript glyphs so the HUD stays tidy.
 */
const SUPERSCRIPT = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
export function superscript(n) {
  return String(n).split('').map((c) => SUPERSCRIPT[c] ?? c).join('');
}

export function sciCompact(value, digits = 2, unit = '') {
  if (!Number.isFinite(value) || value === 0) return trim(value, digits) + (unit ? ` ${unit}` : '');
  const exp = Math.floor(Math.log10(Math.abs(value)));
  if (exp >= -2 && exp <= 4) return `${trim(value, digits)} ${unit}`.trim();
  const mantissa = value / 10 ** exp;
  return `${mantissa.toFixed(digits)} × 10${superscript(exp)} ${unit}`.trim();
}
