/* Arte do Meu GitHub Desktop.
 * - topo: linhas de contorno topográficas geradas em código (marching squares
 *   sobre um campo suave e determinístico). Só no login e nas telas vazias.
 * - colagem: estrelas e rasgos de papel + o recorte do tema (Malcolm X, Fortaleza
 *   ou Guajeru) sobre o relevo ou, nos temas de mapa, sobre as ruas reais.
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

  // ------------------------------------------------------------ colagem integrada
  // Estrelas de papel, rasgos teal e o recorte de Malcolm X desenhados no MESMO
  // SVG das curvas de nível: o relevo sobe em volta de cada peça (as curvas
  // contornam estrelas e foto, como morros) e um grão único cobre tudo.
  // Geometria em px do contêiner (refeita quando ele muda de tamanho);
  // cores só por variáveis CSS (--cg-*), então o tema troca sem redesenhar.
  // Variante: 'g' = html[data-arte="colagem"] (expressiva) | 'f' = "colagem-sutil".
  // Em qualquer outro modo nada é gerado (e o recorte da foto nem carrega).
  // Tema (html[data-arte-tema]): Malcolm X sobre o relevo, ou Fortaleza/Guajeru com
  // as ruas reais do mapa no lugar das curvas de nível (dados em mapas/<nome>.js,
  // gerados por tools/mapas/gerar.mjs e carregados só quando o tema é escolhido).
  const COLLAGE_MODES = { colagem: 'g', 'colagem-sutil': 'f' };
  const REC_AR = 950 / 1320; // todos os recortes têm o viewBox do recorte do Malcolm
  const THEMES = {
    malcolm: { src: '../../assets/arte-malcolm-recorte.svg' },
    fortaleza: { src: '../../assets/arte-fortaleza-recorte.svg', mapa: 'fortaleza', zoom: 1.25, destaque: 'fill' },
    guajeru: { src: '../../assets/arte-guajeru-recorte.svg', mapa: 'guajeru', zoom: 1.15, destaque: 'line', pos: [0.17, 0.6] },
  };
  const themeName = () => (THEMES[document.documentElement.dataset.arteTema] ? document.documentElement.dataset.arteTema : 'malcolm');
  const mapLoading = new Set();
  function mapData(nome) { // undefined enquanto o arquivo carrega; redesenha quando chega
    const M = window.MAPAS && window.MAPAS[nome];
    if (M || mapLoading.has(nome)) return M;
    mapLoading.add(nome);
    const sc = document.createElement('script');
    sc.src = `mapas/${nome}.js`;
    sc.onload = redrawCollages;
    sc.onerror = () => console.error(`arte: não carregou mapas/${nome}.js`);
    document.head.appendChild(sc);
    return undefined;
  }
  let cgN = 0;
  const pathD = (pts) => 'M' + pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join('L') + 'Z';
  function jag(r, pts, step, amp) { // subdivide e desloca na normal: corte de tesoura
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      const L = Math.hypot(x1 - x0, y1 - y0) || 1, n = Math.max(1, Math.round(L / step));
      const nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
      for (let k = 0; k < n; k++) {
        const t = k / n, j = k ? (r() * 2 - 1) * amp : 0;
        out.push([x0 + (x1 - x0) * t + nx * j, y0 + (y1 - y0) * t + ny * j]);
      }
    }
    return out;
  }
  function burstPts(r, cx, cy, R, n, rot, ratio = 0.44, wob = 0.22) {
    const pts = [];
    for (let i = 0; i < n * 2; i++) {
      const a = rot + (Math.PI * i) / n + (r() * 2 - 1) * (Math.PI / n) * 0.25;
      const rr = (i % 2 ? R * ratio : R) * (1 + (r() * 2 - 1) * wob);
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    return jag(r, pts, Math.max(6, R / 20), Math.max(1, R / 120));
  }
  // rasgo de papel: ondas largas (mão puxando) + fibras curtas
  function tornPts(r, anchors, step, wave, fib) {
    const out = [];
    for (let i = 0; i < anchors.length; i++) {
      const [x0, y0] = anchors[i], [x1, y1] = anchors[(i + 1) % anchors.length];
      const L = Math.hypot(x1 - x0, y1 - y0) || 1, n = Math.max(1, Math.round(L / step));
      const nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
      const ph = r() * 6.28, f = 1 + r() * 2.2, ph2 = r() * 6.28;
      for (let k = 0; k < n; k++) {
        const t = k / n, env = Math.sin(Math.PI * t);
        const j = env * wave * (Math.sin(t * f * Math.PI + ph) + 0.45 * Math.sin(t * f * 3.7 * Math.PI + ph2))
          + (k ? (r() * 2 - 1) * fib : 0);
        out.push([x0 + (x1 - x0) * t + nx * j, y0 + (y1 - y0) * t + ny * j]);
      }
    }
    return out;
  }

  // relaxamento (média com os vizinhos, n passadas): arredonda os cantos em "V"
  // que o marching squares deixa nas selas, onde duas curvas quase se tocam
  function relax(p, n = 8) {
    if (p.length < 4) return p;
    const closed = p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1];
    let a = closed ? p.slice(0, -1) : p.slice();
    const m = a.length;
    n = Math.min(n, Math.floor(m / 6)); // anéis pequenos quase não encolhem
    for (let k = 0; k < n; k++) {
      a = a.map((q, i) => {
        if (!closed && (i === 0 || i === m - 1)) return q;
        const b = a[(i - 1 + m) % m], c = a[(i + 1) % m];
        return [(b[0] + 2 * q[0] + c[0]) / 4, (b[1] + 2 * q[1] + c[1]) / 4];
      });
    }
    if (closed) a.push(a[0]);
    return a;
  }
  // safe = retângulo do conteúdo (cartão de login / texto da tela vazia) em px do contêiner
  function collagePlan(W, H, v, safe) {
    const u = H / 100, G = v === 'g';
    const mh = (G ? 55 : 49) * u, mw = mh * REC_AR;
    const mx = W - mw - Math.max(4 * u, W * 0.045), my = H - mh - (G ? 5 : 4.5) * u;
    const photo = { x: mx, y: my, w: mw, h: mh, rot: G ? -2.5 : -1.5 };
    // não encostar no conteúdo: encolhe a estrela até o círculo externo (R·1,2) sair da folga
    const gap = 3 * u;
    const clear = (s) => {
      if (!safe) return s;
      for (let i = 0; i < 40; i++) {
        const dx = Math.max(safe.x - gap - s.x, 0, s.x - (safe.x + safe.w + gap));
        const dy = Math.max(safe.y - gap - s.y, 0, s.y - (safe.y + safe.h + gap));
        if (Math.hypot(dx, dy) >= s.R * 1.2 || s.R < 4 * u) break;
        s.R *= 0.94;
      }
      return s;
    };
    // c: o = laranja, s = areia;  dots: retícula na metade de baixo
    const stars = [
      { x: mx + mw * 0.3, y: my + mh * 0.1, R: mh * (G ? 0.4 : 0.33), n: 11, c: 'o', rot: 0.3, dots: G },
      { x: W - 1 * u, y: H + 2 * u, R: (G ? 27 : 21) * u, n: 9, c: 's', rot: 0.9 },
      { x: 3 * u, y: 5 * u, R: (G ? 27 : 17) * u, n: G ? 11 : 10, c: G ? 'o' : 's', rot: 0.1, dots: G },
    ];
    if (G) stars.push(
      { x: -2 * u, y: H * 0.86, R: 21 * u, n: 9, c: 's', rot: 1.4 },
      { x: W - 15 * u, y: 11 * u, R: 5 * u, n: 8, c: 's', rot: 0.5 });
    else stars.push({ x: W * 0.1, y: H * 0.8, R: 3.6 * u, n: 8, c: 'o', rot: 0.4 });
    stars.forEach(clear);
    const patches = [[ // âncoras do rasgo; o que cai fora da tela não importa
      [mx - (G ? 13 : 8) * u, H + 6 * u], [mx - (G ? 10 : 6) * u, my + mh * (G ? 0.4 : 0.52)],
      [mx + mw * 0.55, my + mh * (G ? 0.1 : 0.3)], [W + 6 * u, my - (G ? 12 : 3) * u], [W + 6 * u, H + 6 * u],
    ]];
    if (G) patches.push([[-6 * u, -6 * u], [32 * u, -6 * u], [26 * u, 14 * u], [9 * u, 31 * u], [-6 * u, 36 * u]]);
    return { u, photo, stars, patches };
  }

  function collageField(seed, W, H, plan) {
    const base = field(seed);
    const p = plan.photo;
    const u = plan.u; // estrelas pequenas: poucos anéis largos (não vira alvo)
    const bumps = plan.stars.map((s) => [s.x / H, s.y / H, Math.max(s.R, 7 * u) / H, Math.min(1, Math.max(0.27, (s.R / (14 * u)) ** 1.5))]);
    bumps.push([(p.x + p.w * 0.5) / H, (p.y + p.h * 0.45) / H, (p.h * 0.5) / H, 1.15]);
    const cx = W / 2 / H;
    return (x, y) => {
      const dc = ((x - cx) / 0.42) ** 2 + ((y - 0.5) / 0.32) ** 2;
      let z = base(x, y) * (1 - 0.6 * Math.exp(-dc * 1.4)); // planície calma no centro
      for (const [bx, by, s, a] of bumps) z += a * 2 * Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (2 * s * s));
      return z;
    };
  }

  // camada de ruas: o mapa cobre a área ("slice") centrado no foco do tema
  function mapLayer(id, M, th, W, H) {
    const s = Math.max(W / M.w, H / M.h) * (th.zoom || 1);
    const [fx, fy] = th.pos || [0.5, 0.5]; // onde o foco cai na tela (fração de W, H)
    const tx = Math.min(0, Math.max(W - M.w * s, W * fx - M.foco[0] * s));
    const ty = Math.min(0, Math.max(H - M.h * s, H * fy - M.foco[1] * s));
    const tf = `transform="translate(${r1(tx)} ${r1(ty)}) scale(${Math.round(s * 1e4) / 1e4})"`;
    const ve = 'vector-effect="non-scaling-stroke"';
    return {
      defs: `<path id="${id}-mi" d="${M.minor}" ${tf} ${ve}/><path id="${id}-ma" d="${M.major}" ${tf} ${ve}/>
  <clipPath id="${id}-agua"><path d="${M.agua}" ${tf}/></clipPath>`,
      under: `<path class="cg-agua" d="${M.agua}" ${tf}/><rect width="${W}" height="${H}" fill="url(#${id}-dots)" class="cg-agua-dots" clip-path="url(#${id}-agua)"/>
  ${M.rios ? `<path class="cg-rio" d="${M.rios}" ${tf} ${ve}/>` : ''}`,
      over: M.destaque ? `<path class="cg-dest cg-dest-${th.destaque}" d="${M.destaque}" ${tf} ${ve}/>` : '',
    };
  }

  function collage(W, H, v, seed, safe, tema = 'malcolm') {
    const id = `cg${++cgN}`, G = v === 'g', r = rng(seed * 131 + (G ? 17 : 3));
    const th = THEMES[tema] || THEMES.malcolm;
    const plan = collagePlan(W, H, v, safe), { u, photo: p } = plan;
    const M = th.mapa && mapData(th.mapa);
    let minor = '', major = '', map = null;
    if (M) map = mapLayer(id, M, th, W, H);
    else if (!th.mapa) {
      const lines = contours(collageField(seed, W, H, plan), W, H, 10, G ? 30 : 26).filter((c) => c.pts.length > 4);
      for (const c of lines) { const d = smooth(relax(c.pts)); if (c.n % 5 === 0) major += d; else minor += d; }
    } // mapa ainda carregando: só as peças de papel; as ruas entram no redesenho
    const patches = plan.patches.map((a) => pathD(tornPts(r, a, 7, 1.3 * u, 1.3)));
    const stars = plan.stars.map((s) => ({ ...s, d: pathD(burstPts(r, s.x, s.y, s.R, s.n, s.rot)) }));
    const sh = Math.max(3, u * 0.6);
    const topoUse = (cls) => `<use href="#${id}-mi" class="cg-mi ${cls}"/><use href="#${id}-ma" class="cg-ma ${cls}"/>`;
    const dotsFor = (s) => `<g clip-path="url(#${id}-st${stars.indexOf(s)})"><rect x="${r1(s.x - s.R)}" y="${r1(s.y)}" width="${r1(s.R * 2)}" height="${r1(s.R)}" fill="url(#${id}-dots)" mask="url(#${id}-fadeDown)"/></g>`;
    const body = `
<defs>
  ${map ? map.defs : `<path id="${id}-mi" d="${minor}"/><path id="${id}-ma" d="${major}"/>`}
  <filter id="${id}-paper" x="-8%" y="-8%" width="116%" height="116%">
    <feTurbulence type="fractalNoise" baseFrequency=".08" numOctaves="2" seed="4" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="4" result="r"/>
    <feGaussianBlur in="r" stdDeviation="${r1(sh * 0.5)}" result="b"/>
    <feOffset in="b" dx="${r1(sh * 0.8)}" dy="${r1(sh * 1.15)}" result="o"/>
    <feFlood class="cg-shadow"/>
    <feComposite in2="o" operator="in" result="s"/>
    <feMerge><feMergeNode in="s"/><feMergeNode in="r"/></feMerge>
  </filter>
  <filter id="${id}-grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".62" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 .07  0 0 0 0 .05  0 0 0 0 .03  2.4 0 0 0 -1.25" result="dark"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 .97  0 0 0 0 .9  0 -2.4 0 0 1.05" result="light"/>
    <feMerge><feMergeNode in="dark"/><feMergeNode in="light"/></feMerge>
  </filter>
  <radialGradient id="${id}-calmG" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset=".42" stop-color="#fff" stop-opacity=".3"/><stop offset=".9" stop-color="#fff"/>
  </radialGradient>
  <mask id="${id}-calm" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#${id}-calmG)"/></mask>
  <linearGradient id="${id}-fadeDownG" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".35" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff"/></linearGradient>
  <mask id="${id}-fadeDown" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#${id}-fadeDownG)"/></mask>
  <pattern id="${id}-dots" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(18)"><circle class="cg-dot" cx="3" cy="3" r="1.25"/></pattern>
  <clipPath id="${id}-patch">${patches.map((d) => `<path d="${d}"/>`).join('')}</clipPath>
  ${stars.map((s, i) => `<clipPath id="${id}-st${i}"><path d="${s.d}"/></clipPath>`).join('')}
  <linearGradient id="${id}-foldH" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset=".48" class="cg-fold-d"/><stop offset=".5" class="cg-fold-l"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>
<g mask="url(#${id}-calm)">${map ? map.under : ''}${topoUse('')}${map ? map.over : ''}</g>
<g filter="url(#${id}-paper)">${patches.map((d) => `<path class="cg-fiber" d="${d}" transform="translate(${r1(-0.45 * u)} ${r1(-0.35 * u)})"/><path class="cg-teal" d="${d}"/>`).join('')}</g>
<g clip-path="url(#${id}-patch)">${topoUse('cg-on')}${G ? `<rect x="${r1(p.x - 20 * u)}" y="${r1(p.y + p.h * 0.45)}" width="${r1(W - p.x + 20 * u)}" height="${r1(H)}" fill="url(#${id}-dots)" class="cg-dots-on" mask="url(#${id}-fadeDown)"/>` : ''}
  ${G ? `${[17 * u, p.y + p.h * 0.64].map((y) => `<rect class="cg-fold" y="${r1(y - 30)}" width="${W}" height="60" fill="url(#${id}-foldH)"/>`).join('')}` : ''}</g>
${stars.map((s) => `<g filter="url(#${id}-paper)"><path class="cg-${s.c}" d="${s.d}"/></g>${s.dots ? dotsFor(s) : ''}`).join('')}
<image class="cg-photo" href="${th.src}" x="${r1(p.x)}" y="${r1(p.y)}" width="${r1(p.w)}" height="${r1(p.h)}" transform="rotate(${p.rot} ${r1(p.x + p.w / 2)} ${r1(p.y + p.h / 2)})"/>
<rect class="cg-grain" width="${W}" height="${H}" filter="url(#${id}-grain)"/>`;
    return svg(`0 0 ${W} ${H}`, body, `art-colagem cg-${v}${map ? ' cg-mapa' : ''}`, `width="${W}" height="${H}"`);
  }

  function mountCollage(el) {
    let last = '', t;
    const content = () => el.parentElement && el.parentElement.querySelector('.login-card, .empty-inner');
    const draw = () => {
      const v = COLLAGE_MODES[document.documentElement.dataset.arte];
      if (!v) { if (last) { el.textContent = ''; last = ''; } return; } // saiu da colagem: limpa
      const W = Math.round(el.clientWidth), H = Math.round(el.clientHeight);
      const c = content();
      const tema = themeName(), th = THEMES[tema];
      const key = `${W}x${H}:${v}:${tema}:${th.mapa && window.MAPAS && window.MAPAS[th.mapa] ? 1 : 0}:${c ? `${c.offsetLeft},${c.offsetTop},${c.offsetWidth},${c.offsetHeight}` : ''}`;
      if (!W || !H || key === last) return;
      last = key;
      const safe = c && c.offsetWidth ? { x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight } : null;
      el.innerHTML = collage(W, H, v, +(el.dataset.seed || 1), safe, tema);
    };
    el.cgDraw = draw;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(draw, last ? 140 : 0); });
    ro.observe(el);
    if (content()) ro.observe(content());
    draw();
  }
  // troca ao vivo pelo menu (theme.js muda html[data-arte] e html[data-arte-tema])
  function redrawCollages() { document.querySelectorAll('[data-art="colagem"]').forEach((el) => el.cgDraw && el.cgDraw()); }
  new MutationObserver(redrawCollages)
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-arte', 'data-arte-tema'] });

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
      if (el.firstElementChild || el.cgDraw) return;
      if (el.dataset.art === 'colagem') mountCollage(el);
      else if (el.dataset.art === 'topo') el.innerHTML = topo(+(el.dataset.seed || 1));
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
