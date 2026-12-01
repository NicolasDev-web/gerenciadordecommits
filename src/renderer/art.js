/* Arte do Meu GitHub Desktop: infográficos editoriais e animações de retorno.
 * Tudo é SVG desenhado à mão aqui mesmo (nada vem da internet), no estilo de
 * jornalismo de dados: papel de jornal, retícula, gráficos, grafos e terminal.
 * As cores vêm das variáveis --a-* do styles.css, então a arte acompanha o tema. */
(function () {
  // ------------------------------------------------------------ utilitários
  const r1 = (n) => Math.round(n * 10) / 10;
  function rng(seed) { // pseudoaleatório determinístico: a arte sai sempre igual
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
  const svg = (viewBox, body, cls = '') =>
    `<svg class="art ${cls}" viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;

  // papel rasgado (recorte de jornal)
  function torn(x, y, w, h, seed, jag = 3, step = 10) {
    const r = rng(seed);
    const pts = [];
    const edge = (x0, y0, x1, y1, nx, ny) => {
      const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
      for (let i = 0; i < n; i++) {
        const t = i / n, j = (r() * 2 - 1) * jag;
        pts.push(`${r1(x0 + (x1 - x0) * t + nx * j)} ${r1(y0 + (y1 - y0) * t + ny * j)}`);
      }
    };
    edge(x, y, x + w, y, 0, 1); edge(x + w, y, x + w, y + h, 1, 0);
    edge(x + w, y + h, x, y + h, 0, 1); edge(x, y + h, x, y, 1, 0);
    return 'M' + pts.join('L') + 'Z';
  }
  // retícula de meio-tom: pontos que crescem numa direção (um único <path>)
  function halftone(cx, cy, R, step, cls, dx = 0, dy = 0) {
    let d = '', row = 0;
    for (let y = cy - R; y <= cy + R; y += step * 0.87, row++) {
      for (let x = cx - R + (row % 2 ? step / 2 : 0); x <= cx + R; x += step) {
        const k = Math.hypot(x - cx, y - cy) / R;
        if (k > 1) continue;
        const dir = dx || dy ? 0.2 + 0.8 * (((x - cx) * dx + (y - cy) * dy) / R + 1) / 2 : 1;
        const rr = r1(step * 0.5 * dir * (1 - k * k * 0.5));
        if (rr < 0.7) continue;
        d += `M${r1(x - rr)} ${r1(y)}a${rr} ${rr} 0 1 0 ${r1(rr * 2)} 0a${rr} ${rr} 0 1 0 ${r1(-rr * 2)} 0`;
      }
    }
    return `<path class="${cls}" d="${d}"/>`;
  }
  // linhas de texto de jornal em colunas
  function columns(x, y, w, h, cols, seed, gap = 8) {
    const r = rng(seed);
    const cw = (w - gap * (cols - 1)) / cols;
    let d = '';
    for (let c = 0; c < cols; c++) {
      const cx = x + c * (cw + gap);
      for (let ly = y; ly <= y + h; ly += 5) {
        const len = ly + 5 > y + h || r() < 0.12 ? cw * (0.35 + r() * 0.45) : cw;
        d += `M${r1(cx)} ${r1(ly)}h${r1(len)}`;
      }
    }
    return `<path class="l hair" d="${d}"/>`;
  }
  const tape = (x, y, w, rot) => `<rect class="tape" x="${x}" y="${y}" width="${w}" height="20" transform="rotate(${rot} ${x + w / 2} ${y + 10})"/>`;
  const poster = (d, off = 7) => `<path class="shadow" d="${d}" transform="translate(${off} ${off + 1})"/><path class="paper" d="${d}"/>`;
  const headline = (x, y, w, lines) => lines.map((t, i) =>
    `<text class="t-display" x="${x}" y="${y + i * 30}" textLength="${w}" lengthAdjust="spacingAndGlyphs">${t}</text>`).join('') +
    `<path class="l" d="M${x} ${y + (lines.length - 1) * 30 + 10}h${w}"/><path class="l hair" d="M${x} ${y + (lines.length - 1) * 30 + 14}h${w}"/>`;
  const mono = (x, y, t, cls = '') => `<text class="t-mono ${cls}" x="${x}" y="${y}">${esc(t)}</text>`;
  // etiqueta com fundo de papel (legível por cima da retícula)
  const tag = (x, y, t, cls = 'acc') => `<rect class="paper o1" x="${x - 4}" y="${y - 10}" width="${r1(t.length * 5.8 + 8)}" height="14"/>${mono(x, y, t, cls)}`;

  // histograma
  function bars(x, base, heights, w, gap, hi) {
    let d = '', a = '';
    heights.forEach((h, i) => {
      const s = `M${x + i * (w + gap)} ${base}v${-h}h${w}v${h}z`;
      if (i === hi) a += s; else d += s;
    });
    return `<path class="fk" d="${d}"/><path class="fa" d="${a}"/>`;
  }
  // grafo de commits: linha principal + um branch que volta (merge)
  function commitGraph(x0, x1, y, lane, nodes, branchFrom, branchTo, branchNodes) {
    const bx0 = nodes[branchFrom], bx1 = nodes[branchTo];
    let g = `<path class="l" d="M${x0} ${y}H${x1}"/>`;
    g += `<path class="la" d="M${bx0} ${y}C${bx0 + 14} ${y} ${bx0 + 14} ${lane} ${bx0 + 28} ${lane}H${bx1 - 28}C${bx1 - 14} ${lane} ${bx1 - 14} ${y} ${bx1} ${y}"/>`;
    g += branchNodes.map((bx) => `<circle class="paper o2a" cx="${bx}" cy="${lane}" r="4.5"/>`).join('');
    g += nodes.slice(0, -1).map((nx) => `<circle class="fk" cx="${nx}" cy="${y}" r="5"/>`).join('');
    const last = nodes[nodes.length - 1];
    g += `<circle class="fa o2" cx="${last}" cy="${y}" r="7"/>`;
    return g;
  }
  // bloco de terminal com texto
  function terminal(x, y, w, h, lines) {
    let t = `<rect class="term" x="${x}" y="${y}" width="${w}" height="${h}"/><rect class="term-bar" x="${x}" y="${y}" width="${w}" height="11"/>`;
    t += `<circle class="fa" cx="${x + 7}" cy="${y + 5.5}" r="2.3"/><circle class="t-dot" cx="${x + 15}" cy="${y + 5.5}" r="2.3"/><circle class="t-dot" cx="${x + 23}" cy="${y + 5.5}" r="2.3"/>`;
    lines.forEach((ln, i) => {
      const yy = y + 25 + i * 13;
      if (ln.startsWith('$ ')) t += `<text class="t-term" x="${x + 8}" y="${yy}"><tspan class="t-prompt">$</tspan> ${esc(ln.slice(2))}</text>`;
      else t += `<text class="t-term dim" x="${x + 8}" y="${yy}">${esc(ln)}</text>`;
    });
    return t;
  }

  // ------------------------------------------------------------ cenas
  function sceneWelcome() {
    const p = torn(40, 34, 520, 300, 7);
    const r = rng(19);
    // dispersão com tendência
    let pts = '';
    for (let i = 0; i < 20; i++) {
      const x = 344 + (i / 19) * 184;
      const y = 206 - (x - 344) * 0.58 + (r() * 2 - 1) * 20;
      pts += i % 5 === 2
        ? `<circle class="paper o2" cx="${r1(x)}" cy="${r1(y)}" r="3.6"/>`
        : `<circle class="fk" cx="${r1(x)}" cy="${r1(y)}" r="3.4"/>`;
    }
    const heights = [26, 44, 34, 66, 82, 54, 102, 74, 60, 90, 122, 48];
    return svg('0 0 600 360', `
      ${poster(p)}
      ${halftone(470, 140, 84, 7, 'fa ht', -0.7, 0.7)}
      ${tape(64, 22, 84, -7)}${tape(468, 318, 84, -9)}
      ${headline(70, 82, 176, ['EDIÇÃO LOCAL'])}
      ${mono(70, 114, 'fig. 1 · commits por semana')}
      <path class="l hair" d="M70 196h220M70 160h220M70 232h220M70 268h220"/>
      ${bars(72, 292, heights, 14, 4.2, 10)}
      <path class="la dash" d="M68 220H294"/>${mono(72, 214, 'média', 'acc')}
      <path class="l" d="M66 292H296"/>
      ${mono(72, 305, 'sem 01')}${mono(256, 305, 'sem 12')}
      <path class="l thin" d="M334 70V222H540"/>
      <path class="l hair" d="M330 108h4M330 146h4M330 184h4M376 222v4M418 222v4M460 222v4M502 222v4"/>
      <path class="la dash" d="M340 210L534 96"/>
      ${pts}
      <circle class="fa o2" cx="522" cy="100" r="6"/>${tag(448, 86, 'HEAD → main')}
      ${tag(340, 66, 'linhas × commits', '')}
      ${commitGraph(334, 540, 274, 252, [344, 378, 412, 446, 480, 514, 532], 1, 4, [424, 450])}
      ${columns(70, 312, 460, 12, 4, 5)}
    `, 'art-welcome');
  }

  function sceneNoChanges() {
    const p = torn(30, 26, 460, 252, 21);
    let marks = '';
    for (let x = 64; x <= 272; x += 26) marks += `<circle class="paper o2" cx="${x}" cy="190" r="3.6"/>`;
    return svg('0 0 520 300', `
      ${poster(p)}
      ${halftone(424, 206, 58, 7, 'fa', 0.6, 0.6)}
      ${tape(218, 16, 74, 4)}
      ${mono(56, 54, 'arquivos alterados · últimas 24h')}
      <path class="l hair" d="M56 80H300M56 110H300M56 140H300M56 170H300"/>
      ${mono(40, 83, '40')}${mono(40, 143, '20')}${mono(46, 193, '0')}
      <path class="l thin" d="M56 64V212H300"/>
      <path class="fk-line" d="M64 190H298"/>
      ${marks}
      <circle class="fa o2" cx="298" cy="190" r="6"/>
      <text class="t-display acc" x="226" y="170" textLength="56" lengthAdjust="spacingAndGlyphs">Δ = 0</text>
      ${terminal(318, 58, 172, 104, ['$ git status', 'On branch main', 'nothing to commit,', 'working tree clean', '$ '])}
      <rect class="caret-blink" x="336" y="127" width="6" height="10"/>
      ${mono(56, 232, 'fig. 2 · tudo em dia')}
      <path class="l" d="M54 244H466"/>
      ${columns(56, 254, 410, 10, 4, 9)}
    `, 'art-nochanges');
  }

  function sceneLogin() {
    const p = torn(24, 24, 412, 340, 41, 4);
    // rede de colaboração
    const r = rng(77);
    const hub = [300, 166];
    const nodes = [];
    for (let i = 0; i < 15; i++) {
      const a = (Math.PI * 2 * i) / 15 + r() * 0.3;
      const d = 36 + r() * 56;
      nodes.push([r1(hub[0] + Math.cos(a) * d * 1.15), r1(hub[1] + Math.sin(a) * d * 0.78)]);
    }
    let edges = nodes.map(([x, y]) => `M${hub[0]} ${hub[1]}L${x} ${y}`).join('');
    for (let i = 0; i < nodes.length; i++) {
      const [x, y] = nodes[i], [x2, y2] = nodes[(i + 1) % nodes.length];
      if (Math.hypot(x - x2, y - y2) < 70) edges += `M${x} ${y}L${x2} ${y2}`;
    }
    const nodeSvg = nodes.map(([x, y], i) => i % 4 === 1
      ? `<circle class="paper o2" cx="${x}" cy="${y}" r="5"/>`
      : `<circle class="fk" cx="${x}" cy="${y}" r="${4 + (i % 3)}"/>`).join('');
    // matriz binária: "GIT" em ASCII
    let bits = '';
    'GIT'.split('').forEach((ch, row) => {
      ch.charCodeAt(0).toString(2).padStart(8, '0').split('').forEach((b, col) => {
        const x = 318 + col * 13, y = 276 + row * 12;
        bits += b === '1' ? `<rect class="fk" x="${x - 4}" y="${y - 4}" width="8" height="8"/>` : `<rect class="paper o1" x="${x - 3.5}" y="${y - 3.5}" width="7" height="7"/>`;
      });
    });
    return svg('0 0 460 390', `
      ${poster(p, 8)}
      ${halftone(316, 160, 100, 8.5, 'fa ht', -0.7, 0.7)}
      ${tape(40, 12, 90, -8)}${tape(340, 350, 90, -6)}
      ${headline(50, 74, 150, ['DIÁRIO', 'DO CÓDIGO'])}
      ${mono(50, 136, 'fig. 3 · colaboração')}
      <path class="l thin" d="${edges}"/>
      ${nodeSvg}
      <circle class="fa o" cx="${hub[0]}" cy="${hub[1]}" r="11"/>
      ${tag(hub[0] + 16, hub[1] - 14, 'origin')}
      ${bars(52, 300, [22, 40, 30, 58, 46, 74, 62, 96], 13, 4, 7)}
      <path class="l" d="M48 300H190"/>
      ${bits}
      ${mono(214, 300, '"GIT" →', 'acc')}
      <path class="l rule" d="M44 314H420"/>
      ${columns(50, 326, 362, 22, 3, 3)}
    `, 'art-login');
  }

  // marca do app: um grafo de commits abstrato
  function brand() {
    return svg('0 0 40 40', `
      <path class="b-s" d="M14 8V32M14 24C14 17 26 19 26 12"/>
      <circle class="b-f" cx="14" cy="9" r="4"/><circle class="b-f" cx="14" cy="31" r="4"/>
      <circle class="b-h" cx="26" cy="11" r="4"/>`, 'art-brand');
  }

  const SCENES = { welcome: sceneWelcome, nochanges: sceneNoChanges, login: sceneLogin, brand };
  function mount(root = document) {
    root.querySelectorAll('[data-art]').forEach((el) => {
      const fn = SCENES[el.dataset.art];
      if (fn && !el.firstElementChild) el.innerHTML = fn();
    });
  }

  // ------------------------------------------------------------ retorno animado
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MS = 1800;
  const hhmm = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  function card(kind, label, scene, title, sub) {
    const el = document.createElement('div');
    el.className = `fx-card fx-${kind}`;
    el.innerHTML = `<div class="fx-head"><span>${esc(label)}</span><span>${hhmm()}</span></div>
      <div class="fx-scene">${scene}</div>
      <div class="fx-cap"><b class="display">${esc(title)}</b><span>${esc(sub)}</span></div>`;
    return el;
  }

  // commit: um novo ponto entra no gráfico e o carimbo bate
  function fxCommit(opts) {
    const pts = [[22, 82], [56, 70], [90, 76], [124, 56], [158, 62], [192, 44]];
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join('');
    const scene = svg('0 0 280 110', `
      <path class="l hair" d="M14 30H270M14 56H270M14 82H270"/>
      <path class="l thin" d="M14 14V98H270"/>
      <path class="l" d="${line}"/>
      ${pts.map(([x, y]) => `<circle class="fk" cx="${x}" cy="${y}" r="3.6"/>`).join('')}
      <g class="fx-seg"><path class="la" d="M192 44L232 24"/></g>
      <g class="fx-ring"><circle class="ring" cx="232" cy="24" r="7"/></g>
      <g class="fx-pt"><circle class="fa o2" cx="232" cy="24" r="6.5"/></g>
      <g transform="translate(222 78) rotate(-8)"><g class="fx-stamp">
        <rect class="stamp" x="-44" y="-15" width="88" height="30"/><rect class="stamp thin" x="-40" y="-11" width="80" height="22"/>
        <text class="t-display stamp-t" x="0" y="7" text-anchor="middle" textLength="64" lengthAdjust="spacingAndGlyphs">COMMIT</text></g></g>
    `);
    return card('commit', 'commit', scene, 'Commit registrado', `${opts.branch || 'branch atual'} · +1 no histórico`);
  }

  // VS Code: linhas de código sendo digitadas numa janela
  function fxVSCode() {
    const rows = [[0, 'cp', 70], [1, 'ca', 44], [1, 'cg', 96], [2, 'cp', 60], [1, 'ca', 30], [0, 'cp', 22]];
    const lines = rows.map(([ind, c, w], i) =>
      `<rect class="code ${c}" x="${40 + ind * 12}" y="${30 + i * 12}" width="${w}" height="5" style="animation-delay:${120 + i * 90}ms"/>`).join('');
    const scene = svg('0 0 280 110', `
      ${terminal(10, 6, 260, 98, [])}
      <path class="gutter" d="M32 22V98"/>
      ${rows.map((_, i) => `<text class="t-term dim small" x="17" y="${35 + i * 12}">${i + 1}</text>`).join('')}
      ${lines}
      <rect class="caret-blink" x="70" y="96" width="5" height="8"/>
      <text class="t-term" x="196" y="96"><tspan class="t-prompt">$</tspan> code .</text>
    `);
    return card('vscode', 'editor', scene, 'Abrindo no VS Code', 'mãos ao código');
  }

  // push: pacotes de dados correm do local até o servidor
  function fxPush() {
    const packets = Array.from({ length: 5 }, (_, i) =>
      `<g class="fx-pk" style="animation-delay:${80 + i * 110}ms"><rect class="fa" x="60" y="50" width="9" height="9"/></g>`).join('');
    const scene = svg('0 0 280 110', `
      <rect class="fk" x="16" y="34" width="40" height="40"/>
      <path class="lw" d="M24 44h24M24 52h18M24 60h22"/>
      ${mono(18, 90, 'local')}
      <path class="l dash" d="M60 54H206"/>
      ${packets}
      <g class="fx-srv">
        <path class="paper o2" d="M214 34v38c0 5 13 8 26 8s26-3 26-8V34"/>
        <ellipse class="paper o2" cx="240" cy="34" rx="26" ry="7"/>
        <path class="l thin" d="M214 47c0 5 13 8 26 8s26-3 26-8M214 60c0 5 13 8 26 8s26-3 26-8"/>
      </g>
      <g class="fx-ok"><circle class="fa" cx="262" cy="76" r="10"/><path class="lw thick" d="M257 76l4 4 7-8"/></g>
      ${mono(222, 98, 'origin')}
    `);
    return card('push', 'push', scene, 'Push concluído', 'commits enviados ao GitHub');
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

  // data de jornal: "terça-feira, 1 de dezembro de 2026"
  function datelines() {
    const s = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    document.querySelectorAll('.dateline').forEach((el) => { el.textContent = s; });
  }

  window.Art = { mount, celebrate, scenes: SCENES };
  const init = () => { mount(); datelines(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
