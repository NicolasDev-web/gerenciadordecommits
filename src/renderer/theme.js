/* Tema claro / escuro.
 * Carregado no <head> (antes de desenhar a tela) para não piscar a cor errada.
 * Preferência: "auto" (segue o sistema), "light" ou "dark", guardada no localStorage. */
(function () {
  const KEY = 'mgd-tema';
  const root = document.documentElement;
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const NAMES = { auto: 'seguindo o sistema', light: 'claro', dark: 'escuro' };
  let pref = 'auto';
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') pref = v;
  } catch (_) { /* armazenamento indisponível: segue o sistema */ }

  const effective = () => (pref === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : pref);

  function apply() {
    const eff = effective();
    root.dataset.theme = eff;
    root.dataset.themePref = pref;
    root.style.colorScheme = eff;
    const label = `Tema: ${NAMES[pref]}${pref === 'auto' ? ` (${eff === 'dark' ? 'escuro' : 'claro'})` : ''} — clique para trocar (Ctrl+Shift+L)`;
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      b.title = label;
      b.setAttribute('aria-label', label);
    });
  }
  function set(p) {
    pref = p === 'light' || p === 'dark' ? p : 'auto';
    try {
      if (pref === 'auto') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, pref);
    } catch (_) { /* ignora */ }
    apply();
  }
  // auto → o oposto do que está na tela → o outro → auto
  function cycle() {
    if (pref === 'auto') set(effective() === 'dark' ? 'light' : 'dark');
    else if (pref === 'light' && (mq && mq.matches)) set('auto');
    else if (pref === 'dark' && !(mq && mq.matches)) set('auto');
    else set(pref === 'light' ? 'dark' : 'light');
  }

  if (mq) {
    const onChange = () => { if (pref === 'auto') apply(); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else mq.addListener(onChange);
  }
  apply();

  // Fonte estreita (condensada) para as manchetes: se nenhuma existir no sistema,
  // o CSS comprime a fonte comum na horizontal para manter o visual de jornal.
  function detectNarrow() {
    try {
      const c = document.createElement('canvas').getContext('2d');
      const probe = 'MMMWWWmmmwww0123';
      const width = (fam) => { c.font = `700 40px ${fam}`; return c.measureText(probe).width; };
      const base = width('monospace');
      const found = ['Liberation Sans Narrow', 'Nimbus Sans Narrow', 'Arial Narrow', 'DejaVu Sans Condensed', 'Roboto Condensed']
        .some((f) => Math.abs(width(`"${f}", monospace`) - base) > 0.5);
      root.classList.toggle('has-narrow', found);
    } catch (_) { /* fica com o padrão comprimido */ }
  }

  document.addEventListener('DOMContentLoaded', () => {
    detectNarrow();
    apply();
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.addEventListener('click', cycle));
  });

  window.Theme = { set, cycle, get: () => pref, effective };
})();
