/**
 * controlPanel.js — declarative controls, built once, kept in sync.
 * ---------------------------------------------------------------------------
 * The panel is described by a schema rather than hand-written DOM: each entry
 * says which slice of `state` it owns, how to display it, and what it means.
 * That keeps index.html clean, makes adding a control a three-line change, and
 * lets `sync()` refresh every label after a preset is applied.
 */

/**
 * Fill the CSS variable that paints the filled part of a range track.
 *
 * input.value already lives in the slider's own coordinate space — a log slider
 * stores log10 of the quantity, and its min/max were set the same way — so the
 * percentage is a plain linear interpolation between them. Taking log10 again
 * here is a tempting and very visible mistake.
 */
function paintTrack(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = Number(input.value);
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', `${Math.min(100, Math.max(0, pct))}%`);
}

function makeSlider(spec, state, onChange, ctx) {
  const wrap = document.createElement('div');
  wrap.className = 'ctl';

  const head = document.createElement('div');
  head.className = 'ctl__head';

  const label = document.createElement('span');
  label.className = 'ctl__label';
  label.textContent = spec.label;

  const value = document.createElement('span');
  value.className = 'ctl__value';

  head.append(label, value);

  const input = document.createElement('input');
  input.type = 'range';
  input.min = spec.log ? Math.log10(spec.min) : spec.min;
  input.max = spec.log ? Math.log10(spec.max) : spec.max;
  input.step = spec.log ? 0.0001 : (spec.step ?? 0.01);
  input.value = spec.log ? Math.log10(state[spec.key]) : state[spec.key];
  input.setAttribute('aria-label', spec.label);

  /**
   * Repaint label, thumb and track from state.
   *
   * Writing input.value matters: presets and keyboard shortcuts change `state`
   * from outside the slider, and a thumb left at its old position would silently
   * discard the preset the moment the user nudged it.
   */
  const render = () => {
    const v = state[spec.key];
    const raw = spec.log ? Math.log10(Math.max(spec.min, Number(v))) : Number(v);
    if (Number(input.value) !== raw) input.value = raw;
    value.textContent = spec.format ? spec.format(v) : String(v);
    paintTrack(input);
  };

  input.addEventListener('input', () => {
    const raw = Number(input.value);
    state[spec.key] = spec.log ? 10 ** raw : raw;
    render();
    onChange(spec.key, state[spec.key]);
  });

  wrap.append(head, input);
  if (spec.hint) {
    const hint = document.createElement('div');
    hint.className = 'ctl__hint';
    hint.textContent = spec.hint;
    wrap.append(hint);
  }

  render();
  return { el: wrap, sync: render, input, spec };
}

function makeToggle(spec, state, onChange, ctx) {
  const wrap = document.createElement('div');
  wrap.className = 'toggle';

  const text = document.createElement('div');
  text.className = 'toggle__text';
  const label = document.createElement('div');
  label.className = 'toggle__label';
  label.textContent = spec.label;
  text.append(label);
  if (spec.hint) {
    const hint = document.createElement('div');
    hint.className = 'toggle__hint';
    hint.textContent = spec.hint;
    text.append(hint);
  }

  const button = document.createElement('button');
  button.className = 'switch';
  button.type = 'button';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-label', spec.label);

  const render = () => button.setAttribute('aria-checked', String(!!state[spec.key]));

  button.addEventListener('click', () => {
    state[spec.key] = !state[spec.key];
    render();
    onChange(spec.key, state[spec.key]);
  });

  wrap.append(text, button);
  render();
  return { el: wrap, sync: render };
}

function makeSegment(spec, state, onChange, ctx) {
  const wrap = document.createElement('div');
  wrap.className = 'ctl';

  if (spec.label) {
    const head = document.createElement('div');
    head.className = 'ctl__head';
    const label = document.createElement('span');
    label.className = 'ctl__label';
    label.textContent = spec.label;
    head.append(label);
    wrap.append(head);
  }

  const seg = document.createElement('div');
  seg.className = 'seg';

  const buttons = spec.options.map((opt) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = opt.label;
    b.addEventListener('click', () => {
      // Record which option was chosen as well as the values it implies, so the
      // segmented control can show its own active state after a sync.
      if (spec.key) state[spec.key] = opt.value;
      Object.assign(state, opt.values);
      ctx.sync();
      onChange(spec.key ?? 'preset', opt.value);
    });
    seg.append(b);
    return b;
  });

  const render = () => {
    buttons.forEach((b, i) => {
      const opt = spec.options[i];
      const active = spec.active ? spec.active(state) : state[spec.key] === opt.value;
      b.setAttribute('aria-pressed', String(active));
    });
  };

  wrap.append(seg);
  if (spec.hint) {
    const hint = document.createElement('div');
    hint.className = 'ctl__hint';
    hint.textContent = spec.hint;
    wrap.append(hint);
  }
  return { el: wrap, sync: render };
}

/**
 * Build the whole panel.
 * @param {HTMLElement} container
 * @param {object} state mutable state object
 * @param {(key:string, value:unknown)=>void} onChange
 * @param {Array} schema returned by controlSchema()
 * @returns {{sync: () => void}}
 */
export function buildPanel(container, state, onChange, schema) {
  const built = [];
  const ctx = { sync: () => {} };
  container.textContent = '';

  for (const group of schema) {
    const section = document.createElement('section');
    section.className = 'group';

    const title = document.createElement('h2');
    title.className = 'group__title';
    title.textContent = group.title;
    section.append(title);

    for (const spec of group.controls) {
      const control =
        spec.type === 'toggle'
          ? makeToggle(spec, state, onChange, ctx)
          : spec.type === 'segment'
            ? makeSegment(spec, state, onChange, ctx)
            : makeSlider(spec, state, onChange, ctx);
      section.append(control.el);
      built.push(control);
    }

    container.append(section);
  }

  const sync = () => built.forEach((c) => c.sync());
  ctx.sync = sync;
  sync();
  return { sync };
}
