/**
 * hud.js — the overlay: title, preset chips, live stats, help sheet.
 * ---------------------------------------------------------------------------
 * Kept separate from controlPanel.js because it reads rather than writes: it
 * shows what the simulation is doing right now (frame time, ray count, camera)
 * and lets you jump between astrophysical objects.
 */

import { trim } from '../core/format.js';

/**
 * @param {HTMLElement} container element holding the preset chips
 * @param {Array} presets from state.js
 * @param {(id:string) => void} onPick
 * @returns {{setActive: (id:string|null) => void}}
 */
export function buildPresetBar(container, presets, onPick) {
  const buttons = new Map();

  for (const preset of presets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset';
    b.textContent = preset.label;
    b.title = preset.notes;
    b.addEventListener('click', () => {
      onPick(preset.id);
      setActive(preset.id);
    });
    container.append(b);
    buttons.set(preset.id, b);
  }

  function setActive(id) {
    for (const [key, el] of buttons) el.setAttribute('aria-pressed', String(key === id));
  }

  return { setActive };
}

/**
 * The live stats strip along the bottom of the viewport.
 * @param {HTMLElement} container
 */
export function buildStats(container) {
  const fields = [
    ['fps', 'fps'],
    ['rays', 'rays/frame'],
    ['steps', 'max steps'],
    ['res', 'buffer'],
    ['rH', 'horizon'],
    ['incl', 'inclination'],
    ['dist', 'distance'],
    ['time', 'simulated'],
  ];

  const cells = new Map();
  container.textContent = '';

  for (const [key, label] of fields) {
    const el = document.createElement('div');
    el.className = 'stat';

    const k = document.createElement('span');
    k.className = 'stat__k';
    k.textContent = label;

    const v = document.createElement('span');
    v.className = 'stat__v';
    v.textContent = '—';

    el.append(k, v);
    container.append(el);
    cells.set(key, v);
  }

  /**
   * @param {object} s { fps, rays, steps, width, height, rHorizon, inclination,
   *                     distance, simulatedTime, lensing }
   */
  return {
    update(s) {
      cells.get('fps').textContent = s.fps.toFixed(0);
      cells.get('rays').textContent = s.rays;
      cells.get('steps').textContent = s.steps;
      cells.get('res').textContent = `${s.width}×${s.height}`;
      cells.get('rH').textContent = `${trim(s.rHorizon, 3)} M`;
      cells.get('incl').textContent = `${trim(s.inclination, 1)}°`;
      cells.get('dist').textContent = `${trim(s.distance, 1)} M`;
      cells.get('time').textContent = `${trim(s.simulatedTime, 1)} M`;
    },
  };
}

/**
 * Wire the help/about sheet: opens on click, closes on Escape or backdrop click.
 * @param {HTMLElement} dialog a <dialog> element
 * @param {HTMLElement} openButton
 */
export function wireHelpDialog(dialog, openButton) {
  openButton.addEventListener('click', () => {
    if (dialog.open) dialog.close();
    else dialog.showModal();
  });
  dialog.addEventListener('click', (e) => {
    // A click whose coordinates land outside the dialog box is a backdrop click.
    const box = dialog.getBoundingClientRect();
    const outside =
      e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    if (outside) dialog.close();
  });
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => dialog.close());
  });
}

/**
 * Collapse/expand the side panels — the "H" key and the Hide button.
 * @param {HTMLElement} button
 * @param {HTMLElement[]} panels elements to fade out along with the body classes
 */
export function wirePanelToggle(button, panels) {
  const apply = () => {
    const hidden = document.body.classList.toggle('panel-hidden');
    document.body.classList.toggle('readouts-hidden', hidden);
    button.setAttribute('aria-expanded', String(!hidden));
    panels.forEach((p) => p.setAttribute('aria-hidden', String(hidden)));
  };
  button.addEventListener('click', apply);
  return { apply };
}
