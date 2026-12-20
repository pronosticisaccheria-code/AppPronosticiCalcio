/**
 * Writes the app icon (design B: white ball on pitch green) and the login ball (design 1) as SVG
 * into frontend/icons/. PNG versions are then rendered with Edge (see docs/STEPS, Fase 5.1):
 *   node tools/make-icons.js
 * The ball geometry is the same as design/icons.html.
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'frontend', 'icons');
const R = 100;
const pt = (a, r, cx = 0, cy = 0) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)];
const poly = (pts) => pts.map((p) => p.map((n) => n.toFixed(2)).join(',')).join(' ');

/** Soccer ball centred at 0,0, radius R: central pentagon, five pentagons towards its corners, hexagons in between. */
function ball(id, { fill = '#fff', patch = '#0b120d', seamW = 3 } = {}) {
  const inner = [0, 1, 2, 3, 4].map((k) => pt(-90 + k * 72, 30));
  const outers = [0, 1, 2, 3, 4].map((k) => {
    const a = -90 + k * 72; const c = pt(a, 84);
    return [0, 1, 2, 3, 4].map((j) => pt(a + 180 + j * 72, 27, c[0], c[1]));
  });
  const seams = [];
  const out = (v) => { const d = Math.hypot(v[0], v[1]); return [v[0] / d * 130, v[1] / d * 130]; };
  for (let k = 0; k < 5; k++) {
    const o = outers[k]; const n = outers[(k + 1) % 5];
    seams.push([inner[k], o[0]], [o[4], n[1]], [o[2], out(o[2])], [o[3], out(o[3])]);
    const m = [(o[4][0] + n[1][0]) / 2, (o[4][1] + n[1][1]) / 2];
    seams.push([m, out(m)]);
  }
  const shape = (pts) => `<polygon points="${poly(pts)}" fill="${patch}" stroke="${patch}" stroke-width="${seamW}" stroke-linejoin="round"/>`;
  const lines = seams.map(([p, q]) => `<line x1="${p[0].toFixed(2)}" y1="${p[1].toFixed(2)}" x2="${q[0].toFixed(2)}" y2="${q[1].toFixed(2)}"/>`).join('');
  return `<defs><clipPath id="${id}"><circle r="${R - 0.5}"/></clipPath></defs><circle r="${R}" fill="${fill}"/>`
    + `<g clip-path="url(#${id})"><g stroke="${patch}" stroke-width="${seamW}" stroke-linecap="round">${lines}</g>${outers.map(shape).join('')}${shape(inner)}</g>`;
}

const stripes = [0, 1, 2, 3].map((i) => `<rect y="${i * 128}" width="512" height="64" fill="#fff" fill-opacity=".06"/>`).join('');
// Full-bleed square: launchers round or mask it themselves; the ball stays inside the maskable safe zone (radius 205).
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">`
  + `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#37cf67"/><stop offset="1" stop-color="#1f9945"/></linearGradient></defs>`
  + `<rect width="512" height="512" fill="url(#g)"/>${stripes}<g transform="translate(256 262) scale(1.55)">${ball('c')}</g></svg>`;
const loginBall = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-104 -104 208 208">${ball('b')}</svg>`;

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'icon.svg'), icon);
fs.writeFileSync(path.join(OUT, 'ball.svg'), loginBall);
console.log('icon.svg, ball.svg written to', OUT);
