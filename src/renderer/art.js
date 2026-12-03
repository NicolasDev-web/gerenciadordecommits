/* Arte do Meu GitHub Desktop.
 * - topo: linhas de contorno topográficas geradas em código (marching squares
 *   sobre um campo suave e determinístico). Só no login e nas telas vazias.
 * - brand: marca do app (grafo de commits mínimo).
 * - icon(): ícones de linha 16×16 usados nas listas.
 * - celebrate(): cartões curtos de retorno (commit, push, VS Code).
 * Cores vêm de variáveis CSS, então tudo acompanha o tema. */
(function () {
  const r1 = (n) => Math.round(n * 10) / 10;
  function rng(seed) { // pseudoaleatório determinístico
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svg = (viewBox, body, cls = '', extra = '') =>
    `<svg class="art ${cls}" viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" ${extra}>${body}</svg>`;

  // ------------------------------------------------------------ topografia
  // Campo suave com "domain warping" de senoides: dá massas orgânicas e ondas longas.
  function field(seed) {
    const r = rng(seed);
    const p = Array.from({ length: 10 }, () => r() * Math.PI * 2);
    const k = 0.75 + r() * 0.5;
    return (x, y) => { // x, y em [0, 1.5] × [0, 1]
      const wx = x + 0.32 * Math.sin(2.1 * y + p[0]) + 0.14 * Math.sin(4.3 * y + 3.1 * x + p[1]);
      const wy = y + 0.28 * Math.sin(1.7 * x + p[2]) + 0.12 * Math.cos(3.9 * x - 2.2 * y + p[3]);
      return Math.sin(2.6 * k * wx + p[4]) * Math.cos(2.2 * wy + p[5])
        + 0.55 * Math.sin(4.1 * wx - 3.3 * wy + p[6])
        + 0.25 * Math.cos(6.7 * wy + 1.9 * wx + p[7])
        + 0.9 * (wy - 0.5) + 0.4 * Math.sin(1.3 * wx + p[8]);
    };
  }

  // Isolinhas por marching squares; segmentos são encadeados em polilinhas.
  function contours(f, W, H, step, levels) {
    const cols = Math.ceil(W / step) + 1, rows = Math.ceil(H / step) + 1;
    const S = 1 / H; // normaliza para a altura
    const v = new Float64Array(cols * rows);
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const z = f(i * step * S, j * step * S);
      v[j * cols + i] = z;
      if (z < lo) lo = z; if (z > hi) hi = z;
    }
    const out = [];
    for (let n = 1; n <= levels; n++) {
      const L = lo + ((hi - lo) * n) / (levels + 1);
      const pts = new Map(); // id da aresta → [x, y]
      const adj = new Map(); // id → vizinhos
      const edgePt = (id, x0, y0, z0, x1, y1, z1) => {
        if (!pts.has(id)) { const t = (L - z0) / (z1 - z0); pts.set(id, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); }
        return id;
      };
      const link = (a, b) => {
        (adj.get(a) || adj.set(a, []).get(a)).push(b);
        (adj.get(b) || adj.set(b, []).get(b)).push(a);
      };
      for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
        const a = v[j * cols + i], b = v[j * cols + i + 1], c = v[(j + 1) * cols + i + 1], d = v[(j + 1) * cols + i];
        const idx = (a > L ? 8 : 0) | (b > L ? 4 : 0) | (c > L ? 2 : 0) | (d > L ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const x = i * step, y = j * step, s = step;
        const T = () => edgePt(`h${i},${j}`, x, y, a, x + s, y, b);
        const R = () => edgePt(`v${i + 1},${j}`, x + s, y, b, x + s, y + s, c);
        const B = () => edgePt(`h${i},${j + 1}`, x, y + s, d, x + s, y + s, c);
        const Lf = () => edgePt(`v${i},${j}`, x, y, a, x, y + s, d);
        switch (idx) {
          case 1: case 14: link(Lf(), B()); break;
          case 2: case 13: link(B(), R()); break;
          case 3: case 12: link(Lf(), R()); break;
          case 4: case 11: link(T(), R()); break;
          case 6: case 9: link(T(), B()); break;
          case 7: case 8: link(Lf(), T()); break;
          case 5: link(Lf(), T()); link(B(), R()); break;
          case 10: link(Lf(), B()); link(T(), R()); break;
        }
      }
      const seen = new Set();
      const walk = (start) => {
        const line = [start]; seen.add(start);
        let cur = start;
        for (;;) {
          const nx = (adj.get(cur) || []).find((q) => !seen.has(q));
          if (!nx) break;
          seen.add(nx); line.push(nx); cur = nx;
        }
        return line.map((id) => pts.get(id));
      };
      for (const [id, nb] of adj) if (nb.length === 1 && !seen.has(id)) out.push({ n, pts: walk(id) });
      for (const id of adj.keys()) if (!seen.has(id)) { const l = walk(id); l.push(l[0]); out.push({ n, pts: l }); }
    }
    return out;
  }
  // polilinha → curva suave (quadráticas pelos pontos médios)
  function smooth(p) {
    if (p.length < 3) return `M${p.map((q) => `${r1(q[0])} ${r1(q[1])}`).join('L')}`;
    let d = `M${r1(p[0][0])} ${r1(p[0][1])}`;
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
      d += `Q${r1(p[i][0])} ${r1(p[i][1])} ${r1(mx)} ${r1(my)}`;
    }
    const z = p[p.length - 1];
    return d + `L${r1(z[0])} ${r1(z[1])}`;
  }
  const topoCache = new Map();
  function topo(seed = 1) {
    if (topoCache.has(seed)) return topoCache.get(seed);
    const W = 1500, H = 1000;
    const lines = contours(field(seed), W, H, 12, 26).filter((c) => c.pts.length > 4);
    let minor = '', major = '';
    for (const c of lines) { if (c.n % 5 === 0) major += smooth(c.pts); else minor += smooth(c.pts); }
    const out = svg(`0 0 ${W} ${H}`, `<path class="tp-minor" d="${minor}"/><path class="tp-major" d="${major}"/>`, 'art-topo', 'preserveAspectRatio="xMidYMid slice"');
    topoCache.set(seed, out);
    return out;
  }

  // ------------------------------------------------------------ marca e ícones
  function brand() {
    return svg('0 0 24 24', `
      <path class="b-s" d="M8 5v14M8 15c0-4 8-3 8-8"/>
      <circle class="b-f" cx="8" cy="5" r="2.2"/><circle class="b-f" cx="8" cy="19" r="2.2"/>
      <circle class="b-h" cx="16" cy="6.5" r="2.2"/>`, 'art-brand');
  }
  const ICONS = {
    repo: '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M5.5 2.5v11"/>',
    branch: '<circle cx="5" cy="3.8" r="1.6"/><circle cx="5" cy="12.2" r="1.6"/><circle cx="11" cy="5.2" r="1.6"/><path d="M5 5.4v5.2M11 6.8c0 2.6-6 1.8-6 3.6"/>',
    lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/>',
    commit: '<circle cx="8" cy="8" r="2.4"/><path d="M1.5 8h4.1M10.4 8h4.1"/>',
    check: '<path d="M3.5 8.4l2.9 2.9 6.1-6.6"/>',
    x: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
  };
  const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 16 16" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  const SCENES = { brand };
  function mount(root = document) {
    root.querySelectorAll('[data-art]').forEach((el) => {
      if (el.firstElementChild) return;
      if (el.dataset.art === 'topo') el.innerHTML = topo(+(el.dataset.seed || 1));
      else if (SCENES[el.dataset.art]) el.innerHTML = SCENES[el.dataset.art]();
    });
  }

  // ------------------------------------------------------------ retorno animado
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MS = 2200;

  function card(kind, scene, title, meta) {
    const el = document.createElement('div');
    el.className = `fx-card fx-${kind}`;
    el.innerHTML = `<div class="fx-scene">${scene}</div>
      <div class="fx-cap"><b>${esc(title)}</b>${meta ? `<span>${esc(meta)}</span>` : ''}</div>`;
    return el;
  }

  // commit: o grafo ganha um nó novo, com uma onda de contorno
  function fxCommit(opts) {
    const xs = [14, 42, 70, 98];
    const scene = svg('0 0 160 40', `
      <path class="fx-line" d="M6 20H98"/>
      <path class="fx-seg" d="M98 20H136" pathLength="1"/>
      ${xs.map((x) => `<circle class="fx-node" cx="${x}" cy="20" r="3.2"/>`).join('')}
      <circle class="fx-ring r1" cx="136" cy="20" r="6"/><circle class="fx-ring r2" cx="136" cy="20" r="6"/>
      <circle class="fx-head" cx="136" cy="20" r="4.6"/>`);
    return card('commit', scene, 'Commit feito', opts.branch || '');
  }

  // push: um pulso percorre a linha do local até o remoto
  function fxPush() {
    const scene = svg('0 0 160 40', `
      <path class="fx-line" d="M18 20H142"/>
      <path class="fx-trail" d="M18 20H142" pathLength="1"/>
      <circle class="fx-node" cx="18" cy="20" r="4"/>
      <g class="fx-remote"><circle class="fx-node hollow" cx="142" cy="20" r="6"/></g>
      <circle class="fx-ring r1" cx="142" cy="20" r="6"/>
      <g class="fx-pulse"><circle class="fx-head" cx="18" cy="20" r="3.4"/></g>
      <path class="fx-check" d="M138.6 20.2l2.4 2.4 4.4-4.8" pathLength="1"/>`);
    return card('push', scene, 'Push concluído', 'origin');
  }

  // VS Code: linhas de código sendo escritas
  function fxVSCode() {
    const rows = [[0, 54], [1, 38], [1, 70], [2, 46], [0, 22]];
    const scene = svg('0 0 160 40', rows.map(([ind, w], i) =>
      `<rect class="fx-code${i === 2 ? ' acc' : ''}" x="${10 + ind * 10}" y="${3 + i * 7.4}" width="${w}" height="3" rx="1.5" style="animation-delay:${120 + i * 110}ms"/>`).join(''));
    return card('vscode', scene, 'Abrindo no VS Code', '');
  }

  const FX = { commit: fxCommit, vscode: fxVSCode, push: fxPush };
  const queue = [];
  let running = false;
  function celebrate(kind, opts = {}) {
    if (!FX[kind]) return;
    if (running) { if (queue.length < 2) queue.push([kind, opts]); return; }
    let el;
    try { el = FX[kind](opts); } catch (e) { console.error(e); return; }
    running = true;
    const host = document.getElementById('fx') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'fx' }));
    if (reduced()) el.classList.add('fx-calm');
    host.appendChild(el);
    setTimeout(() => {
      el.remove();
      running = false;
      const next = queue.shift();
      if (next) celebrate(next[0], next[1]);
    }, MS);
  }

  window.Art = { mount, celebrate, icon, topo };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount()); else mount();
})();
