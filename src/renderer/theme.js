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

  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.addEventListener('click', cycle));
  });

  // Arte de fundo (colagem no login e nas telas vazias): 'poster' | 'adesivo' | 'off'.
  // Desligada, a imagem nem carrega: o src só é posto no <img> do modo ativo.
  const ART_KEY = 'mgd-arte';
  const ART_MODES = ['poster', 'adesivo', 'off'];
  let art = 'poster';
  try {
    const v = localStorage.getItem(ART_KEY);
    if (v === '0') { art = 'off'; localStorage.setItem(ART_KEY, 'off'); } // valor antigo (liga/desliga)
    else if (ART_MODES.includes(v)) art = v;
  } catch (_) { /* ignora */ }
  function applyArt() {
    root.dataset.arte = art;
    document.querySelectorAll('.arte img[data-mode]').forEach((img) => {
      if (img.dataset.mode === art && !img.getAttribute('src')) img.src = img.dataset.src;
    });
    document.querySelectorAll('[data-arte-opt]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.arteOpt === art)));
  }
  function setArt(mode) {
    art = ART_MODES.includes(mode) ? mode : 'poster';
    try { if (art === 'poster') localStorage.removeItem(ART_KEY); else localStorage.setItem(ART_KEY, art); } catch (_) { /* ignora */ }
    applyArt();
  }
  applyArt();
  document.addEventListener('DOMContentLoaded', applyArt);

  window.Theme = { set, cycle, get: () => pref, effective, art: { get: () => art, set: setArt } };
})();
