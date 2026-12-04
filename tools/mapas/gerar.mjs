#!/usr/bin/env node
/* Gera as artes de mapa (Fortaleza e Guajeru) a partir do OpenStreetMap.
 *
 *   node tools/mapas/gerar.mjs --baixar   # baixa os dados do Overpass para tools/mapas/.cache
 *   node tools/mapas/gerar.mjs            # só gera, a partir do cache
 *
 * Saídas (versionadas; o app não acessa a internet):
 *   assets/arte-<nome>.svg          pôster  (mesmo esqueleto e viewBox de arte-malcolm.svg)
 *   assets/arte-<nome>-recorte.svg  adesivo (mesmo viewBox de arte-malcolm-recorte.svg)
 *   src/renderer/mapas/<nome>.js    ruas/água para o fundo da colagem (art.js)
 *
 * Dados © colaboradores do OpenStreetMap, licença ODbL. */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(ROOT, 'tools', 'mapas', '.cache');
const OSM = '© colaboradores do OpenStreetMap (ODbL)';

// ------------------------------------------------------------ download
const FORTALEZA = 302588, GUAJERU = 5522132; // relações no OSM
const BB_F = '-3.93,-38.70,-3.66,-38.36', BB_G = '-3.875,-38.525,-3.790,-38.435';
const QUERIES = {
  limites: `relation(${FORTALEZA});relation(${GUAJERU});`,
  bairros: `area(${3600000000 + FORTALEZA})->.f;relation(area.f)["boundary"="administrative"]["admin_level"="10"];`,
  fort_vias: `way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"](${BB_F});`,
  fort_agua: `(way["natural"="coastline"](-3.95,-38.72,-3.62,-38.33);way["waterway"="river"](${BB_F});way["natural"="water"](${BB_F});relation["natural"="water"](${BB_F}););`,
  guaj_vias: `way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian)$"](${BB_G});`,
  guaj_agua: `(way["waterway"~"^(river|stream|canal)$"](${BB_G});way["natural"="water"](${BB_G});relation["natural"="water"](${BB_G}););`,
};
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
async function baixar() {
  mkdirSync(CACHE, { recursive: true });
  for (const [nome, q] of Object.entries(QUERIES)) {
    const body = new URLSearchParams({ data: `[out:json][timeout:240];${q}out geom qt;` });
    let ok = false;
    for (let t = 0; t < 8 && !ok; t++) {
      const url = SERVERS[t % SERVERS.length];
      try {
        const res = await fetch(url, { method: 'POST', body, headers: { 'User-Agent': 'map-art-generator/1.0' } });
        const txt = await res.text();
        if (res.ok && txt.trimStart().startsWith('{')) { writeFileSync(join(CACHE, `${nome}.json`), txt); ok = true; }
      } catch (_) { /* tenta de novo */ }
      if (!ok) await new Promise((r) => setTimeout(r, 10000));
    }
    if (!ok) throw new Error(`Overpass indisponível para ${nome}; tente mais tarde.`);
    console.log('baixado', nome);
  }
}
const load = (n) => JSON.parse(readFileSync(join(CACHE, `${n}.json`), 'utf8')).elements;

// ------------------------------------------------------------ geometria
function rng(seed) { // mesmo gerador de art.js
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// lon/lat → metros num plano local (equiretangular), y para baixo
function projector(lat0, lon0) {
  const k = 111320, c = Math.cos((lat0 * Math.PI) / 180);
  return ({ lat, lon }) => [(lon - lon0) * k * c, (lat0 - lat) * k];
}
function simplify(pts, tol) { // Douglas-Peucker
  if (pts.length < 3) return pts;
  const [fx, fy] = pts[0], [lx, ly] = pts[pts.length - 1];
  if (pts.length > 4 && Math.hypot(fx - lx, fy - ly) < 1e-6) { // anel fechado: parte no ponto mais distante
    let mi = 1, md = -1;
    for (let i = 1; i < pts.length - 1; i++) { const d = Math.hypot(pts[i][0] - fx, pts[i][1] - fy); if (d > md) { md = d; mi = i; } }
    return simplify(pts.slice(0, mi + 1), tol).concat(simplify(pts.slice(mi), tol).slice(1));
  }
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// junta segmentos pelas pontas (anéis de multipolígono, costa)
function chains(segs) {
  const key = (p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
  const rest = segs.map((s) => s.slice());
  const out = [];
  while (rest.length) {
    let cur = rest.pop();
    for (let grew = true; grew;) {
      grew = false;
      for (let i = 0; i < rest.length; i++) {
        const s = rest[i];
        const h = key(cur[0]), t = key(cur[cur.length - 1]), sh = key(s[0]), stt = key(s[s.length - 1]);
        if (t === sh) cur = cur.concat(s.slice(1));
        else if (t === stt) cur = cur.concat(s.slice().reverse().slice(1));
        else if (h === stt) cur = s.concat(cur.slice(1));
        else if (h === sh) cur = s.slice().reverse().concat(cur.slice(1));
        else continue;
        rest.splice(i, 1); grew = true; break;
      }
    }
    out.push(cur);
  }
  return out;
}
const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
const centroid = (p) => { let x = 0, y = 0, a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length], f = p[i][0] * q[1] - q[0] * p[i][1]; x += (p[i][0] + q[0]) * f; y += (p[i][1] + q[1]) * f; a += f; } return [x / (3 * a), y / (3 * a)]; };
const bbox = (lines) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const l of lines) for (const [x, y] of l) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; } return { x0, y0, x1, y1 }; };

// elemento OSM → lista de linhas (lon/lat) e de anéis externos
const wayLL = (e) => (e.geometry || []).map((g) => ({ lat: g.lat, lon: g.lon }));
function polysOf(e, P) { // anéis externos projetados
  if (e.type === 'way') { const p = wayLL(e).map(P); return p.length > 3 ? [p] : []; }
  const outer = (e.members || []).filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => m.geometry.map(P));
  return chains(outer).filter((c) => c.length > 3);
}

// caminho SVG compacto (relativo); dec = casas decimais
function pathOf(lines, dec, closed = false) {
  const f = 10 ** dec, R = (v) => Math.round(v * f);
  const n = (v) => (dec ? String(v / f) : String(v));
  let d = '';
  for (const l of lines) {
    if (l.length < 2) continue;
    let [px, py] = [R(l[0][0]), R(l[0][1])];
    d += `M${n(px)} ${n(py)}`;
    let seg = '';
    for (let i = 1; i < l.length; i++) {
      const x = R(l[i][0]), y = R(l[i][1]);
      if (x === px && y === py) continue;
      const dx = x - px, dy = y - py;
      seg += `${seg ? ' ' : 'l'}${n(dx)}${dy < 0 ? '' : ' '}${n(dy)}`;
      px = x; py = y;
    }
    d += seg.replace(/ -/g, '-') + (closed ? 'z' : '');
  }
  return d;
}
// transforma linhas em metros para o espaço de desenho
const xf = (lines, s, ox, oy) => lines.map((l) => l.map(([x, y]) => [x * s + ox, y * s + oy]));
const keepIn = (lines, b, m = 0) => lines.filter((l) => l.some(([x, y]) => x > b.x0 - m && x < b.x1 + m && y > b.y0 - m && y < b.y1 + m));

// ------------------------------------------------------------ peças de papel (como em art.js)
const r1 = (v) => Math.round(v * 10) / 10;
const pd = (pts) => 'M' + pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join('L') + 'Z';
function jag(r, pts, step, amp) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const L = Math.hypot(x1 - x0, y1 - y0) || 1, n = Math.max(1, Math.round(L / step));
    const nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
    for (let k = 0; k < n; k++) { const t = k / n, j = k ? (r() * 2 - 1) * amp : 0; out.push([x0 + (x1 - x0) * t + nx * j, y0 + (y1 - y0) * t + ny * j]); }
  }
  return out;
}
function burst(r, cx, cy, R, n, rot, ratio = 0.44, wob = 0.22) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (Math.PI * i) / n + (r() * 2 - 1) * (Math.PI / n) * 0.25;
    const rr = (i % 2 ? R * ratio : R) * (1 + (r() * 2 - 1) * wob);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return pd(jag(r, pts, Math.max(6, R / 20), Math.max(1, R / 120)));
}
// tira de papel com uma palavra (igual às do pôster do Malcolm)
function strip(r, x, y, rot, text, size, small = false) {
  const tl = text.length * size * (small ? 0.43 : 0.41) + (small ? 0 : 6);
  const k = size / (small ? 34 : 96); // proporções da tira do Malcolm
  const padX = (small ? 13 : 16) * k, w = tl + padX * 2, h = (small ? 50.7 : 117.9) * k;
  const pts = jag(r, [[0, 0], [w, 0], [w, h], [0, h]], 12.2, 1.2);
  const by = (small ? 35.2 : 86.8) * k;
  return `<g transform="translate(${x} ${y}) rotate(${rot})"><path class="strip${small ? ' small' : ''}" d="${pd(pts)}"/><text${small ? ' class="attr"' : ''} x="${r1(padX)}" y="${r1(by)}" font-size="${size}" textLength="${r1(tl)}" lengthAdjust="spacingAndGlyphs">${text}</text></g>`;
}

// filtros e texturas copiados do pôster do Malcolm (mesmo papel, mesmo grão)
const malcolm = readFileSync(join(ROOT, 'assets', 'arte-malcolm.svg'), 'utf8');
const PANEL_CLIP = malcolm.match(/<clipPath id="panelClip"><path d="([^"]+)"/)[1];
const DEFS_POSTER = malcolm.slice(malcolm.indexOf('<defs>') + 6, malcolm.indexOf('<clipPath id="panelClip">'));
const malcolmRec = readFileSync(join(ROOT, 'assets', 'arte-malcolm-recorte.svg'), 'utf8');
const MOTTLE = malcolm.match(/<filter id="mottle"[^]*?<\/filter>/)[0];
const DEFS_REC = malcolmRec.slice(malcolmRec.indexOf('<defs>') + 6, malcolmRec.indexOf('<clipPath id="cut">')).replace(/<!--[^]*?-->\s*/g, '') + '  ' + MOTTLE + '\n';

// ------------------------------------------------------------ cenas
const deg = (v, pos, neg) => { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60); return `${d}°${String(m).padStart(2, '0')}′${v < 0 ? neg : pos}`; };

function build(cfg) {
  const { nome, P, recorte, fundoMajor, fundoMinor, dentroMajor, dentroMinor, limites = [], aguaPolys, rios, mar, destaque, titulo, linha2, seed } = cfg;
  const r = rng(seed);
  // encaixa o recorte na área da "foto" do pôster
  const bb = bbox([recorte]);
  const AW = cfg.areaW, AH = cfg.areaH;
  const s = Math.min(AW / (bb.x1 - bb.x0), AH / (bb.y1 - bb.y0));
  const ox = cfg.areaX + (AW - (bb.x1 - bb.x0) * s) / 2 - bb.x0 * s;
  const oy = cfg.areaY + (AH - (bb.y1 - bb.y0) * s) / 2 - bb.y0 * s;
  const T = (ls) => xf(ls, s, ox, oy);
  const tolPx = 0.55;
  const S = (ls) => T(ls).map((l) => simplify(l, tolPx));
  const view = { x0: -40, y0: -40, x1: 1040, y1: 1640 };
  const cut = simplify(T([recorte])[0], 0.5);
  const cutD = pathOf([cut], 1, true);
  const cb = bbox([cut]);
  const ccx = (cb.x0 + cb.x1) / 2, ccy = (cb.y0 + cb.y1) / 2;
  const lift = cfg.lift; // o recorte "sai" do mapa: leve giro e deslocamento
  const liftT = `translate(${lift.dx} ${lift.dy}) rotate(${lift.rot} ${r1(ccx)} ${r1(ccy)})`;

  const inView = (ls) => keepIn(S(ls), view);
  const bgMinor = pathOf(inView(fundoMinor), 1), bgMajor = pathOf(inView(fundoMajor), 1);
  const inCut = (ls) => keepIn(S(ls), { x0: cb.x0, y0: cb.y0, x1: cb.x1, y1: cb.y1 }, 4);
  const pMinor = pathOf(inCut(dentroMinor), 1), pMajor = pathOf(inCut(dentroMajor), 1);
  const pLim = pathOf(inCut(limites), 1, true);
  const pAgua = pathOf(keepIn(S(aguaPolys), view), 1, true);
  const pRios = pathOf(inView(rios), 1);
  const pMar = mar ? pathOf(S([mar]), 1, true) : '';
  const pDest = destaque ? pathOf(S([destaque]), 1, true) : '';
  const dc = destaque ? T([[centroid(destaque)]])[0][0] : null;

  // estrelas de papel atrás do recorte (laranja no alto, areia embaixo)
  const st1 = burst(r, cfg.estrelas[0][0], cfg.estrelas[0][1], cfg.estrelas[0][2], 9, 0.4);
  const st2 = burst(r, cfg.estrelas[1][0], cfg.estrelas[1][1], cfg.estrelas[1][2], 8, 1.1);
  const estrelaDest = dc ? burst(r, dc[0], dc[1], cfg.estrelaDestR, 8, 0.2, 0.42, 0.12) : '';

  const titleWords = titulo.split(' ');
  let tx = cfg.tira[0];
  const tiras = titleWords.map((w, i) => {
    const fs = cfg.fonte || 96;
    const g = strip(r, r1(tx), cfg.tira[1] + (i % 2) * 7, [-1.5, 1.2, -0.6][i % 3], w, fs);
    tx += w.length * fs * 0.41 + 6 + 32 + 18;
    return g;
  }).join('') + strip(r, cfg.tira2[0], cfg.tira2[1], -1, linha2, 34, true);

  const defsMapa = `
  <clipPath id="cut"><path d="${cutD}"/></clipPath>
  <pattern id="dots" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(18)"><circle cx="3.5" cy="3.5" r="1.5" fill="#1d1710" fill-opacity=".5"/></pattern>
  <pattern id="dotsP" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(18)"><circle cx="3" cy="3" r="${cfg.reticula ? 1.45 : 1.2}" fill="${cfg.reticula || '#2a2118'}" fill-opacity="${cfg.reticula ? '.75' : '.38'}"/></pattern>
  <linearGradient id="fadeG" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff"/></linearGradient>
  <mask id="fade" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#fadeG)"/></mask>
  <style>
    .strip { fill: #e6dcb8; }
    text { font-family: 'Nimbus Roman','Liberation Serif','Times New Roman',serif; fill: #2a2118; }
    .attr { letter-spacing: .01em; }
    .bg { fill: none; stroke: #e6dcb8; stroke-linecap: round; stroke-linejoin: round; }
    .ink { fill: none; stroke: #2a2118; stroke-linecap: round; stroke-linejoin: round; }
  </style>`;

  // a "foto": impressão do mapa em papel, recortada na forma do lugar
  const peca = `
    <g filter="url(#shadow)"><path d="${cutD}" fill="#f3ecda" stroke="#f3ecda" stroke-width="${cfg.borda}" stroke-linejoin="round"/></g>
    <g clip-path="url(#cut)">
      <rect x="${r1(cb.x0 - 10)}" y="${r1(cb.y0 - 10)}" width="${r1(cb.x1 - cb.x0 + 20)}" height="${r1(cb.y1 - cb.y0 + 20)}" fill="#e9e0ca"/>
      <rect x="${r1(cb.x0 - 10)}" y="${r1(cb.y0 - 10)}" width="${r1(cb.x1 - cb.x0 + 20)}" height="${r1(cb.y1 - cb.y0 + 20)}" filter="url(#mottle)" opacity=".35"/>
      ${pAgua ? `<path d="${pAgua}" fill="#3a5a4f" fill-opacity=".8"/>` : ''}
      ${pRios ? `<path class="ink" d="${pRios}" stroke="#3a5a4f" stroke-width="${cfg.wRio}"/>` : ''}
      ${pDest ? `<path d="${pDest}" fill="#bd5f19" fill-opacity=".9"/>` : ''}
      ${pLim ? `<path class="ink" d="${pLim}" stroke-width="1" stroke-opacity=".38" stroke-dasharray="4 4"/>` : ''}
      <path class="ink" d="${pMinor}" stroke-width="${cfg.wMinor}" stroke-opacity=".62"/>
      <path class="ink" d="${pMajor}" stroke-width="${cfg.wMajor}"/>
      <rect x="${r1(cb.x0)}" y="${r1(ccy)}" width="${r1(cb.x1 - cb.x0)}" height="${r1(cb.y1 - ccy)}" fill="url(#dotsP)" mask="url(#fade)" opacity="${cfg.reticula ? '.9' : '.55'}"/>
    </g>
    ${estrelaDest ? `<g filter="url(#shadow)"><path d="${estrelaDest}" fill="#bd5f19"/></g>` : ''}`;

  const poster = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1600" width="1000" height="1600">
<title>${titulo} — ${linha2.replace(/^— /, '')}</title>
<desc>Mapa: ${OSM}</desc>
<defs>${DEFS_POSTER}  <clipPath id="panelClip"><path d="${PANEL_CLIP}"/></clipPath>${defsMapa}
</defs>

<g filter="url(#panelShadow)"><path d="${PANEL_CLIP}" fill="#3a5a4f"/></g>
<g clip-path="url(#panelClip)">
  ${pMar ? `<path d="${pMar}" fill="#2c463d"/><path d="${pMar}" fill="url(#dots)" opacity=".55"/>` : ''}
  ${pAgua ? `<path d="${pAgua}" fill="#2c463d"/>` : ''}
  ${pRios ? `<path class="bg" d="${pRios}" stroke="#7d978c" stroke-opacity=".55" stroke-width="${cfg.wRio}"/>` : ''}
  <path class="bg" d="${bgMinor}" stroke-opacity=".14" stroke-width="${cfg.wMinor}"/>
  <path class="bg" d="${bgMajor}" stroke-opacity=".3" stroke-width="${cfg.wMajor}"/>
  ${cfg.fundoContorno ? `<path class="bg" d="${cutD}" stroke-opacity=".5" stroke-width="1.6" stroke-dasharray="7 6"/>` : ''}
  <rect width="1000" height="1600" filter="url(#mottle)" opacity=".9"/>
  <rect x="470" y="0" width="60" height="1600" fill="url(#foldV)"/>
  <rect x="0" y="770" width="1000" height="60" fill="url(#foldH)"/>

  <g filter="url(#shadow)"><path d="${st1}" fill="#bd5f19"/></g>
  <g filter="url(#shadow)"><path d="${st2}" fill="#d2b58d"/></g>

  <g transform="${liftT}">${peca}
  </g>

  <g filter="url(#shadow)">${tiras}</g>
  <text x="${cfg.osm[0]}" y="${cfg.osm[1]}" font-size="15" style="fill:#e6dcb8;fill-opacity:.55;font-family:'DejaVu Sans Mono','Liberation Mono',monospace">${OSM}</text>

  <rect width="1000" height="1600" filter="url(#grain)" opacity=".26"/>
</g>
</svg>
`;

  const rec = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="28 236 950 1320" width="950" height="1320">
<title>${titulo} — ${linha2.replace(/^— /, '')}</title>
<desc>Mapa: ${OSM}</desc>
<defs>${DEFS_REC}${defsMapa}
</defs>
<g filter="url(#grainIn)">
  <g transform="${liftT}">${peca}
  </g>
  <g filter="url(#shadow)">${tiras}</g>
</g>
</svg>
`;
  writeFileSync(join(ROOT, 'assets', `arte-${nome}.svg`), poster);
  writeFileSync(join(ROOT, 'assets', `arte-${nome}-recorte.svg`), rec);
  console.log(`assets/arte-${nome}.svg ${(poster.length / 1024).toFixed(0)} KB · recorte ${(rec.length / 1024).toFixed(0)} KB`);
}

// dados para o fundo da colagem: unidades inteiras de `m` metros
function dados(nome, { ext, m, major, minor, agua, rios, destaque, foco }) {
  const b = { x0: ext.x0, y0: ext.y0, x1: ext.x1, y1: ext.y1 };
  const T = (ls) => keepIn(ls, b, 200).map((l) => simplify(l.map(([x, y]) => [(x - b.x0) / m, (y - b.y0) / m]), 0.6));
  const o = {
    w: Math.round((b.x1 - b.x0) / m), h: Math.round((b.y1 - b.y0) / m),
    foco: [Math.round((foco[0] - b.x0) / m), Math.round((foco[1] - b.y0) / m)],
    major: pathOf(T(major), 0), minor: pathOf(T(minor), 0),
    agua: pathOf(T(agua), 0, true), rios: pathOf(T(rios), 0),
    destaque: destaque ? pathOf(T([destaque]), 0, true) : '',
  };
  mkdirSync(join(ROOT, 'src', 'renderer', 'mapas'), { recursive: true });
  const js = `/* ${nome}: ruas e água para o fundo da colagem (gerado por tools/mapas/gerar.mjs). Mapa: ${OSM}. */\n(window.MAPAS = window.MAPAS || {})[${JSON.stringify(nome)}] = ${JSON.stringify(o)};\n`;
  writeFileSync(join(ROOT, 'src', 'renderer', 'mapas', `${nome}.js`), js);
  console.log(`src/renderer/mapas/${nome}.js ${(js.length / 1024).toFixed(0)} KB`);
}

// ------------------------------------------------------------ main
if (process.argv.includes('--baixar')) await baixar();
if (!existsSync(join(CACHE, 'limites.json'))) { console.error('Sem cache: rode com --baixar.'); process.exit(1); }

const limites = load('limites'), bairros = load('bairros');
const relF = limites.find((e) => e.id === FORTALEZA), relG = limites.find((e) => e.id === GUAJERU);
const fvias = load('fort_vias'), fagua = load('fort_agua'), gvias = load('guaj_vias'), gagua = load('guaj_agua');
const hw = (els, re) => els.filter((e) => re.test(e.tags?.highway || ''));
const linesOf = (els, P) => els.map((e) => wayLL(e).map(P)).filter((l) => l.length > 1);
const waterPolys = (els, P, minA) => els.filter((e) => e.tags?.natural === 'water').flatMap((e) => polysOf(e, P)).filter((p) => Math.abs(area(p)) > minA);

// ---------- Fortaleza
{
  const P = projector(-3.79, -38.52);
  const contorno = polysOf(relF, P).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
  const guaj = polysOf(relG, P)[0];
  const major = linesOf(hw(fvias, /^(motorway|trunk|primary)$/), P);
  const minor = linesOf(hw(fvias, /^(secondary|tertiary)$/), P);
  const lims = bairros.flatMap((e) => polysOf(e, P));
  const agua = waterPolys(fagua, P, 25000);
  const rios = linesOf(fagua.filter((e) => e.tags?.waterway === 'river'), P);
  // mar: a costa (terra à esquerda no OSM) fechada por cantos bem ao norte
  const costa = chains(fagua.filter((e) => e.tags?.natural === 'coastline').map((e) => wayLL(e).map(P)))
    .sort((a, b) => b.length - a.length)[0];
  const c0 = costa[0], c1 = costa[costa.length - 1], far = 60000;
  const mar = costa.concat([[c1[0], c1[1] - far], [c0[0] + far, c1[1] - far], [c0[0] + far, c0[1]]]);
  build({
    nome: 'fortaleza', P, recorte: contorno, seed: 43,
    fundoMajor: major, fundoMinor: minor, dentroMajor: major, dentroMinor: minor, limites: lims,
    aguaPolys: agua, rios, mar, destaque: guaj,
    areaX: 50, areaY: 310, areaW: 900, areaH: 800, borda: 26, lift: { dx: 10, dy: -14, rot: -2 },
    wMajor: 2.4, wMinor: 1.1, wRio: 1.6, fundoContorno: true, estrelaDestR: 30,
    estrelas: [[190, 300, 190], [900, 1540, 150]], fonte: 116,
    titulo: 'Fortaleza', linha2: `— Ceará · ${deg(-3.7172, '', 'S')} ${deg(-38.5431, '', 'O')}`,
    tira: [70, 1080], tira2: [92, 1240], osm: [70, 1580],
  });
  const fb = bbox([contorno]);
  const padX = 5500, padY = 3500;
  dados('fortaleza', {
    ext: { x0: fb.x0 - padX, y0: fb.y0 - padY, x1: fb.x1 + padX, y1: fb.y1 + padY }, m: 20,
    major, minor, agua: [mar, ...agua], rios, destaque: guaj, foco: [(fb.x0 + fb.x1) / 2, (fb.y0 + fb.y1) / 2],
  });
}

// ---------- Guajeru
{
  const P = projector(-3.8324, -38.4796);
  const contorno = polysOf(relG, P)[0];
  const major = linesOf(hw(gvias, /^(motorway|trunk|primary|secondary|tertiary)$/), P);
  const minor = linesOf(hw(gvias, /^(unclassified|residential|living_street|pedestrian)$/), P);
  const agua = waterPolys(gagua, P, 1500);
  const rios = linesOf(gagua.filter((e) => /^(river|stream|canal)$/.test(e.tags?.waterway || '')), P);
  const [cx, cy] = centroid(contorno);
  const ll = { lat: -3.8324 - cy / 111320, lon: -38.4796 + cx / (111320 * Math.cos((-3.8324 * Math.PI) / 180)) };
  build({
    nome: 'guajeru', P, recorte: contorno, seed: 77,
    fundoMajor: major, fundoMinor: minor, dentroMajor: major, dentroMinor: minor,
    aguaPolys: agua, rios, mar: null, destaque: null,
    areaX: 150, areaY: 330, areaW: 790, areaH: 900, borda: 24, lift: { dx: 14, dy: -18, rot: 2.5 }, reticula: '#bd5f19',
    wMajor: 6, wMinor: 3, wRio: 3, fundoContorno: true,
    estrelas: [[230, 300, 200], [880, 1500, 170]], fonte: 124,
    titulo: 'Guajeru', linha2: `— Fortaleza, CE · ${deg(ll.lat, '', 'S')} ${deg(ll.lon, '', 'O')}`,
    tira: [66, 1170], tira2: [88, 1340], osm: [70, 1580],
  });
  const ext = { x0: cx - 2600, y0: cy - 3000, x1: cx + 4900, y1: cy + 3300 }; // mais mapa a leste: na colagem o bairro fica à esquerda do cartão
  dados('guajeru', { ext, m: 4, major, minor, agua, rios, destaque: contorno, foco: [cx, cy] });
}
