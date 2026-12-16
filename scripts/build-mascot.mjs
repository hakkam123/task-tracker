/**
 * Builds Azrael the owl, the task tracker mascot, from one rig.
 *
 *   npm run mascot
 *
 * The owl is drawn once as a rig of named parts (head, wings, lids, pupils, bell, ...).
 * The same rig produces:
 *   assets/mascot/rig.svg                every part and expression, classed, for CSS animation on the web
 *   assets/mascot/<pose>.svg             static poses (transparent)
 *   apps/api/assets/mascot/<pose>.gif    looping animations for Telegram (sendAnimation)
 *   apps/api/assets/mascot/<pose>.png    static fallback cards for Telegram
 *   apps/api/assets/mascot/avatar.png    bot profile picture (set it in @BotFather)
 *   apps/web/public/icons/*.png          PWA / home-screen icons
 *
 * Style: flat sticker. Ink outline on every part, white die-cut border and a hard offset
 * shadow (SVG filter, rendered by browsers and by resvg alike). No gradients.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import gifenc from 'gifenc';

const { GIFEncoder, quantize, applyPalette } = gifenc;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const INK = '#1F1B2E';
export const C = {
  body: '#4A45C2',
  wing: '#332F99',
  face: '#FFF8EC',
  belly: '#FFE2A3',
  chevron: '#E8A93A',
  iris: '#FFC93C',
  beak: '#FF8A3D',
  blush: '#FF9EC7',
  sun: '#FFC93C',
  paper: '#FFF6E5',
  dot: '#F0DDBA',
  cap: '#5CB8FF',
};
const CONFETTI = ['#FF6B57', '#3ECF8E', '#5CB8FF', '#FF9EC7', '#FFC93C', '#B69CFF'];

/** Pivots in rig coordinates; the web CSS uses the same numbers as transform-origin. */
export const PIVOT = { head: [256, 250], wingL: [122, 258], wingR: [390, 258], bell: [468, 144], feet: [256, 462] };

/** Which optional parts each mood shows. */
export const MOODS = {
  idle: ['open'],
  hello: ['open', 'wave'],
  celebrate: ['happy', 'confetti'],
  sleep: ['sleep', 'zzz', 'cap'],
  curious: ['open'],
  alert: ['open', 'alert', 'bell'],
  confused: ['open', 'confused', 'bubble'],
};

// ---------------------------------------------------------------- helpers
const ol = (w = 7) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const attr = (t) => (t ? ` transform="${t}"` : '');
const n = (x) => +x.toFixed(2);
const rot = (deg, [cx, cy]) => (deg ? `rotate(${n(deg)} ${cx} ${cy})` : '');

const VIEW = '-24 -24 560 560';
const defs = (id) => `
  <defs>
    <filter id="${id}" x="-10%" y="-10%" width="125%" height="125%" color-interpolation-filters="sRGB">
      <feMorphology in="SourceAlpha" operator="dilate" radius="9" result="grown"/>
      <feFlood flood-color="#FFFFFF" result="white"/>
      <feComposite in="white" in2="grown" operator="in" result="border"/>
      <feFlood flood-color="${INK}" result="ink"/>
      <feComposite in="ink" in2="grown" operator="in" result="inkShape"/>
      <feOffset in="inkShape" dx="9" dy="11" result="shadow"/>
      <feMerge><feMergeNode in="shadow"/><feMergeNode in="border"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>`;

// ---------------------------------------------------------------- geometry
const TUFTS = `
  <path d="M170 152 Q150 92 116 68 Q178 78 216 128 Z" fill="${C.body}" ${ol()}/>
  <path d="M342 152 Q362 92 396 68 Q334 78 296 128 Z" fill="${C.body}" ${ol()}/>`;
const BODY = `<path d="M256 104 C352 104 404 176 404 280 C404 392 340 462 256 462 C172 462 108 392 108 280 C108 176 160 104 256 104 Z" fill="${C.body}" ${ol()}/>`;
const CHEVRONS = [
  [226, 346], [256, 346], [286, 346],
  [211, 376], [241, 376], [271, 376], [301, 376],
  [226, 406], [256, 406], [286, 406],
]
  .map(([x, y]) => `<path d="M${x - 9} ${y} Q${x} ${y + 9} ${x + 9} ${y}" stroke="${C.chevron}" stroke-width="5" stroke-linecap="round" fill="none"/>`)
  .join('');
const BELLY = `<path d="M256 300 C318 300 352 350 346 400 C340 440 302 458 256 458 C210 458 172 440 166 400 C160 350 194 300 256 300 Z" fill="${C.belly}" ${ol(5)}/>${CHEVRONS}`;
const FEET = [222, 290]
  .map((x) => [-12, 0, 12].map((d) => `<ellipse cx="${x + d}" cy="462" rx="8.5" ry="7.5" fill="${C.beak}" ${ol(4)}/>`).join(''))
  .join('');
const FACE = `<path d="M256 196 C236 150 150 140 134 214 C122 276 186 306 256 282 C326 306 390 276 378 214 C362 140 276 150 256 196 Z" fill="${C.face}" ${ol(5)}/>`;
const CHEEKS = `
  <ellipse cx="158" cy="270" rx="17" ry="10" fill="${C.blush}" opacity="0.8"/>
  <ellipse cx="354" cy="270" rx="17" ry="10" fill="${C.blush}" opacity="0.8"/>`;
const BEAK = `<path d="M256 252 C266 252 272 258 270 266 L259 290 Q256 295 253 290 L242 266 C240 258 246 252 256 252 Z" fill="${C.beak}" ${ol(5)}/>`;
const EYE_X = [200, 312];

const WING_L = `M116 250 C78 290 80 370 132 410 C150 360 150 300 116 250 Z`;
const WING_R = `M396 250 C434 290 432 370 380 410 C362 360 362 300 396 250 Z`;

const brow = (d) => `<path d="${d}" stroke="${INK}" stroke-width="9" stroke-linecap="round" fill="none"/>`;

// ---------------------------------------------------------------- the rig
/**
 * web: every optional part is included and classed (CSS decides what shows and how it moves).
 * Otherwise only the mood's parts are drawn and the frame values `f` become transform attributes.
 */
export function rig({ web = false, mood = 'idle', f = {}, filterId = 'az-stk' } = {}) {
  const shown = new Set(MOODS[mood]);
  const part = (name, body, t = '') => {
    if (web) return `<g class="az-v az-v-${name}">${body}</g>`;
    return shown.has(name) ? `<g${attr(t)}>${body}</g>` : '';
  };
  const cls = (c) => (web ? ` class="${c}"` : '');

  const lid = (cx) => {
    const l = f.lid ?? 0;
    if (!web && l <= 0) return '';
    const t = web ? '' : `translate(0 ${n(176 * (1 - l))}) scale(1 ${n(l)})`;
    return `<ellipse${cls('az-lid')} cx="${cx}" cy="224" rx="48" ry="48" fill="${C.body}" ${ol(5)}${attr(t)}/>`;
  };
  const pupilT = web
    ? ''
    : [`translate(${n(f.gx ?? 0)} ${n(f.gy ?? 0)})`, f.pupilScale ? `translate(256 228) scale(${f.pupilScale}) translate(-256 -228)` : '']
        .filter(Boolean)
        .join(' ');

  const eyesOpen = `
    ${EYE_X.map((cx) => `<circle cx="${cx}" cy="224" r="46" fill="#fff" ${ol(5)}/>`).join('')}
    <g${cls('az-pupils')}${attr(pupilT)}>
      ${EYE_X.map(
        (cx) => `
        <circle cx="${cx}" cy="228" r="27" fill="${C.iris}"/>
        <circle cx="${cx}" cy="228" r="15" fill="${INK}"/>
        <circle cx="${cx - 8}" cy="219" r="6.5" fill="#fff"/>
        <circle cx="${cx + 7}" cy="235" r="3" fill="#fff"/>`,
      ).join('')}
    </g>
    ${EYE_X.map(lid).join('')}`;

  const eyesHappy = EYE_X.map((cx) => `<path d="M${cx - 30} 238 Q${cx} 198 ${cx + 30} 238" stroke="${INK}" stroke-width="11" stroke-linecap="round" fill="none"/>`).join('');
  /** Asleep: just a soft closed line per eye. No lashes, no brows. */
  const eyesSleep = EYE_X.map((cx) => `<path d="M${cx - 30} 226 Q${cx} 250 ${cx + 30} 226" stroke="${INK}" stroke-width="10" stroke-linecap="round" fill="none"/>`).join('');

  const cap = `
    <path d="M196 132 C220 70 300 56 348 92 C370 108 388 132 396 160 C360 136 300 120 230 140 Z" fill="${C.cap}" ${ol(6)}/>
    <path d="M188 142 C240 116 320 116 374 140" stroke="#fff" stroke-width="16" stroke-linecap="round" fill="none"/>
    <circle cx="400" cy="166" r="15" fill="#fff" ${ol(5)}/>`;

  const bell = `
    <g transform="translate(468 178) rotate(12) scale(0.9)">
      <path d="M-30 -12 Q-44 -30 -38 -48 M30 -12 Q44 -30 38 -48" stroke="${INK}" stroke-width="5" stroke-linecap="round" fill="none"/>
      <path d="M-26 18 C-26 -10 -16 -28 0 -28 C16 -28 26 -10 26 18 L34 28 L-34 28 Z" fill="${C.sun}" ${ol(5)}/>
      <circle cx="0" cy="38" r="8.5" fill="${C.beak}" ${ol(4)}/>
      <circle cx="0" cy="-34" r="7" fill="${C.sun}" ${ol(4)}/>
      <path d="M-12 -12 Q-14 4 -14 14" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none"/>
    </g>`;

  const zzz = [`M376 136 h30 l-30 32 h30`, `M422 86 h22 l-22 24 h22`, `M456 46 h16 l-16 17 h16`]
    .map((d, i) => {
      const p = ((f.zzz ?? 0) + i / 3) % 1;
      const t = web ? '' : `translate(${n(8 * p)} ${n(-30 * p)})`;
      const op = web ? '' : ` opacity="${n(Math.sin(Math.PI * p))}"`;
      return `<path${cls(`az-z az-z${i}`)} d="${d}" stroke="${INK}" stroke-width="${8 - i * 1.5}" stroke-linecap="round" stroke-linejoin="round" fill="none"${op}${attr(t)}/>`;
    })
    .join('');

  const bubble = `
    <g${cls('az-bubble')}${attr(web ? '' : `translate(0 ${n(f.bubbleY ?? 0)})`)}>
      <path d="M402 128 L386 150 L420 136 Z" fill="#fff" ${ol(5)}/>
      <circle cx="430" cy="96" r="42" fill="#fff" ${ol(5)}/>
      <path d="M414 86 Q414 66 431 66 Q448 66 448 84 Q448 97 433 103 L433 111" stroke="${INK}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      <circle cx="433" cy="126" r="6" fill="${INK}"/>
    </g>`;

  const waveLines = `
    <path d="M478 214 Q496 200 512 206" stroke="${INK}" stroke-width="6" stroke-linecap="round" fill="none"/>
    <path d="M486 244 Q504 236 520 244" stroke="${INK}" stroke-width="6" stroke-linecap="round" fill="none" opacity="0.6"/>`;

  const confetti = Array.from({ length: 14 }, (_, i) => {
    const x = 20 + ((i * 37) % 470);
    const phase = (i * 0.137) % 1;
    const color = CONFETTI[i % CONFETTI.length];
    const shape =
      i % 3 === 0 ? `<circle cx="0" cy="0" r="7" fill="${color}" ${ol(3)}/>` : `<rect x="-10" y="-5" width="20" height="10" rx="3" fill="${color}" ${ol(3)}/>`;
    if (web) return `<g class="az-cf" style="--i:${i}"><g transform="translate(${x} -20)">${shape}</g></g>`;
    const p = ((f.confetti ?? 0) + phase) % 1;
    const y = -30 + p * 540;
    const r = (i % 2 ? 1 : -1) * 360 * p + i * 25;
    return `<g transform="translate(${n(x + 12 * Math.sin(p * 6 + i))} ${n(y)}) rotate(${n(r)})" opacity="${n(Math.min(1, (1 - p) * 4))}">${shape}</g>`;
  }).join('');

  // Body transforms (frames only): bob, squash on landing, breathing.
  const sx = 1 + (f.squash ?? 0) + (f.breathe ?? 0) * 0.3;
  const sy = 1 - (f.squash ?? 0) * 1.4 + (f.breathe ?? 0);
  const bobT = web
    ? ''
    : [f.bobY ? `translate(0 ${n(f.bobY)})` : '', sx !== 1 || sy !== 1 ? `translate(256 462) scale(${n(sx)} ${n(sy)}) translate(-256 -462)` : '']
        .filter(Boolean)
        .join(' ');
  const headT = web ? '' : rot(f.head ?? 0, PIVOT.head);
  const shadowScale = 1 - 0.45 * Math.min(1, Math.abs(f.bobY ?? 0) / 40);

  return `
    ${part('confetti', confetti)}
    <ellipse${cls('az-shadow')} cx="256" cy="478" rx="${web ? 112 : n(112 * shadowScale)}" ry="12" fill="${INK}" opacity="0.18"/>
    <g${cls('az-bob')} filter="url(#${filterId})"${attr(bobT)}>
      <g${cls('az-tilt')}${attr(headT)}>${TUFTS}</g>
      ${BODY}
      ${BELLY}
      ${FEET}
      <g${cls('az-tilt az-head')}${attr(headT)}>
        ${FACE}
        ${CHEEKS}
        ${part('open', eyesOpen)}
        ${part('happy', eyesHappy)}
        ${part('sleep', eyesSleep)}
        ${part('alert', brow('M166 166 Q198 148 230 162') + brow('M282 162 Q314 148 346 166'))}
        ${part('confused', brow('M168 172 Q198 168 228 176') + brow('M284 158 Q316 138 346 156'))}
        ${BEAK}
        ${part('cap', cap)}
      </g>
      <path${cls('az-wing az-wing-l')} d="${WING_L}" fill="${C.wing}" ${ol()}${attr(web ? '' : rot(f.wingL ?? 0, PIVOT.wingL))}/>
      <path${cls('az-wing az-wing-r')} d="${WING_R}" fill="${C.wing}" ${ol()}${attr(web ? '' : rot(f.wingR ?? 0, PIVOT.wingR))}/>
      ${part('bell', `<g${cls('az-bell')}${attr(web ? '' : rot(f.bell ?? 0, PIVOT.bell))}>${bell}</g>`)}
      ${part('bubble', bubble)}
    </g>
    <g${cls('az-fx')}${attr(bobT)}>
      ${part('wave', `<g${cls('az-wave')}${web ? '' : ` opacity="${n(0.4 + 0.6 * Math.abs(Math.sin((f.t ?? 0) * Math.PI * 6)))}"`}>${waveLines}</g>`)}
      ${part('zzz', zzz)}
    </g>`;
}

// ---------------------------------------------------------------- animation (Telegram GIFs)
const TAU = Math.PI * 2;
const S = Math.sin;
const blink = (t, at, w = 0.05) => Math.max(0, 1 - Math.abs(t - at) / w);

/** t in [0, 1) → frame values. Loops seamlessly. The web CSS mirrors these motions. */
export const ANIM = {
  hello: (t) => ({ t, wingR: -150 + 14 * S(TAU * 3 * t), head: 5 * S(TAU * t), bobY: -4 * Math.abs(S(TAU * 3 * t)), gx: 4, gy: 2, lid: blink(t, 0.8) }),
  remind: (t) => ({ t, wingR: -150, bell: 20 * S(TAU * 4 * t), bobY: -3 * Math.abs(S(TAU * 2 * t)), pupilScale: 1.12, gy: -3, head: 2 * S(TAU * 2 * t) }),
  done: (t) => {
    const j = Math.abs(S(TAU * t));
    const ground = (1 - j) ** 6;
    return { t, bobY: -38 * j, squash: 0.07 * ground, wingL: 150 + 16 * S(TAU * 4 * t), wingR: -150 - 16 * S(TAU * 4 * t), confetti: t };
  },
  sleep: (t) => ({ t, breathe: 0.025 * S(TAU * t), zzz: t, head: -3 }),
  confused: (t) => ({ t, head: 8 * S(TAU * t), wingL: 150 + 8 * S(TAU * 2 * t), bubbleY: 5 * S(TAU * 2 * t), gx: -7, gy: -7, lid: blink(t, 0.55) }),
};
const POSE_MOOD = { hello: 'hello', remind: 'alert', done: 'celebrate', sleep: 'sleep', confused: 'confused' };
/** Frame used for the static image of each pose. */
const KEY_T = { hello: 0.08, remind: 0.06, done: 0.25, sleep: 0.3, confused: 0.25 };

const svgDoc = (inner, { bg = '', size = 512 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW}" width="${size}" height="${size}">${defs('az-stk')}${bg}${inner}</svg>`;

/** Paper with a dot grid and a sun disc: the Telegram card. */
const paperBg = (() => {
  let dots = '';
  for (let y = -12; y < 540; y += 28) for (let x = -12; x < 540; x += 28) dots += `<circle cx="${x}" cy="${y}" r="2.6" fill="${C.dot}"/>`;
  return `<rect x="-24" y="-24" width="560" height="560" fill="${C.paper}"/>${dots}<circle cx="256" cy="276" r="196" fill="${C.sun}" opacity="0.55"/>`;
})();

const render = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size }, background: 'rgba(0,0,0,0)' }).render();
const png = (svg, size) => render(svg, size).asPng();

function writeGif(file, pose, { size = 360, frames = 24, fps = 12 } = {}) {
  const imgs = [];
  for (let i = 0; i < frames; i++) {
    const svg = svgDoc(rig({ mood: POSE_MOOD[pose], f: ANIM[pose](i / frames) }), { bg: paperBg });
    imgs.push(render(svg, size).pixels);
  }
  // One shared palette (sampled from every 4th frame) so colours don't flicker between frames.
  const sample = Buffer.concat(imgs.filter((_, i) => i % 4 === 0));
  const palette = quantize(sample, 256);
  const gif = GIFEncoder();
  imgs.forEach((rgba, i) =>
    gif.writeFrame(applyPalette(rgba, palette), size, size, { palette: i === 0 ? palette : undefined, delay: Math.round(1000 / fps), repeat: 0 }),
  );
  gif.finish();
  writeFileSync(file, gif.bytes());
}

// ---------------------------------------------------------------- write
const svgDir = path.join(root, 'assets/mascot');
const apiDir = path.join(root, 'apps/api/assets/mascot');
const iconDir = path.join(root, 'apps/web/public/icons');
for (const d of [svgDir, apiDir, iconDir]) mkdirSync(d, { recursive: true });

// Web rig: every part classed; the React component swaps the filter id per instance.
writeFileSync(
  path.join(svgDir, 'rig.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW}" class="az-svg" aria-hidden="true" focusable="false">${defs('az-stk')}${rig({ web: true })}</svg>`,
);

for (const pose of Object.keys(ANIM)) {
  const inner = rig({ mood: POSE_MOOD[pose], f: ANIM[pose](KEY_T[pose]) });
  writeFileSync(path.join(svgDir, `${pose}.svg`), svgDoc(inner));
  writeFileSync(path.join(apiDir, `${pose}.png`), png(svgDoc(inner, { bg: paperBg }), 640));
  writeGif(path.join(apiDir, `${pose}.gif`), pose);
}
writeFileSync(path.join(svgDir, 'neutral.svg'), svgDoc(rig({ mood: 'idle', f: { gy: 2 } })));

// Head-and-shoulders on sun: avatar, favicon, app icons.
const head = (scale, dy) => `<g transform="translate(256 ${256 + dy}) scale(${scale}) translate(-256 -290)">${rig({ mood: 'idle', f: { gy: 2 } })}</g>`;
const square = (s) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${s}" height="${s}">${defs('az-stk')}`;

const avatar = `${square(512)}<clipPath id="c"><circle cx="256" cy="256" r="256"/></clipPath><g clip-path="url(#c)"><rect width="512" height="512" fill="${C.sun}"/>${head(1.25, 70)}</g></svg>`;
writeFileSync(path.join(svgDir, 'avatar.svg'), avatar);
writeFileSync(path.join(apiDir, 'avatar.png'), png(avatar, 640));
writeFileSync(path.join(root, 'apps/web/public/favicon.svg'), avatar);

// "any" icon: rounded sun tile with an ink border. Maskable: full bleed, owl inside the 80% safe zone.
const anyIcon = `${square(512)}<clipPath id="t"><rect x="12" y="12" width="488" height="488" rx="112"/></clipPath>
  <g clip-path="url(#t)"><rect width="512" height="512" fill="${C.sun}"/>${head(1.1, 80)}</g>
  <rect x="12" y="12" width="488" height="488" rx="112" fill="none" stroke="${INK}" stroke-width="14"/></svg>`;
const maskable = `${square(512)}<rect width="512" height="512" fill="${C.sun}"/><g transform="translate(51 51) scale(0.8)">${head(1.0, 60)}</g></svg>`;
writeFileSync(path.join(iconDir, 'icon-192.png'), png(anyIcon, 192));
writeFileSync(path.join(iconDir, 'icon-512.png'), png(anyIcon, 512));
writeFileSync(path.join(iconDir, 'maskable-512.png'), png(maskable, 512));
writeFileSync(path.join(iconDir, 'apple-touch-icon.png'), png(maskable, 180));

// Contact sheet for the README.
const sheetPoses = ['hello', 'remind', 'done', 'sleep', 'confused'];
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${560 * 5} 560" width="${560 * 5}" height="560">${defs('az-stk')}
  <rect width="${560 * 5}" height="560" fill="${C.paper}"/>
  ${sheetPoses.map((p, i) => `<g transform="translate(${560 * i + 24} 24)">${rig({ mood: POSE_MOOD[p], f: ANIM[p](KEY_T[p]) })}</g>`).join('')}
</svg>`;
writeFileSync(path.join(svgDir, 'sheet.png'), png(sheet, 2000));

console.log('Azrael rig, poses, GIFs and app icons written.');
