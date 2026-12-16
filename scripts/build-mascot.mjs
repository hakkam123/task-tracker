/**
 * Builds Azrael the owl, the task tracker mascot.
 *
 *   node scripts/build-mascot.mjs
 *
 * Outputs
 *   assets/mascot/<pose>.svg           transparent, for the web app
 *   apps/api/assets/mascot/<pose>.png  on a warm card, for Telegram (photos lose transparency)
 *   apps/api/assets/mascot/avatar.png  round avatar for the bot profile (set it in @BotFather)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const C = {
  body: '#3D3A9E',
  bodyLight: '#5B57D6',
  wing: '#2C2A7A',
  face: '#F1EEFF',
  belly: '#FFE9BD',
  chevron: '#F2C46E',
  iris: '#FFB020',
  pupil: '#1C1A44',
  beak: '#FF8A3D',
  blush: '#FF8FB1',
  gold: '#FFC23D',
  goldDark: '#E39A00',
};

// ---------------------------------------------------------------- parts
const defs = `
  <defs>
    <linearGradient id="bodyGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.bodyLight}"/>
      <stop offset="1" stop-color="${C.body}"/>
    </linearGradient>
    <linearGradient id="cardGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFF8EA"/>
      <stop offset="1" stop-color="#FFE6B8"/>
    </linearGradient>
    <linearGradient id="avatarGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFD36B"/>
      <stop offset="1" stop-color="#FF9A3D"/>
    </linearGradient>
  </defs>`;

const shadow = `<ellipse cx="256" cy="474" rx="112" ry="12" fill="#1C1A44" opacity="0.10"/>`;

const tufts = `
  <path d="M170 152 Q150 92 116 68 Q178 78 216 128 Z" fill="${C.body}"/>
  <path d="M342 152 Q362 92 396 68 Q334 78 296 128 Z" fill="${C.body}"/>`;

const body = `<path d="M256 104 C352 104 404 176 404 280 C404 392 340 462 256 462 C172 462 108 392 108 280 C108 176 160 104 256 104 Z" fill="url(#bodyGrad)"/>`;

const chevrons = [
  [226, 346], [256, 346], [286, 346],
  [211, 376], [241, 376], [271, 376], [301, 376],
  [226, 406], [256, 406], [286, 406],
]
  .map(([x, y]) => `<path d="M${x - 9} ${y} Q${x} ${y + 9} ${x + 9} ${y}" stroke="${C.chevron}" stroke-width="4.5" stroke-linecap="round" fill="none"/>`)
  .join('');
const belly = `<path d="M256 300 C318 300 352 350 346 400 C340 440 302 458 256 458 C210 458 172 440 166 400 C160 350 194 300 256 300 Z" fill="${C.belly}"/>${chevrons}`;

const face = `<path d="M256 196 C236 150 150 140 134 214 C122 276 186 306 256 282 C326 306 390 276 378 214 C362 140 276 150 256 196 Z" fill="${C.face}"/>`;

const beak = `<path d="M256 252 C266 252 272 258 270 266 L259 290 Q256 295 253 290 L242 266 C240 258 246 252 256 252 Z" fill="${C.beak}"/>`;

const cheeks = `
  <ellipse cx="158" cy="270" rx="17" ry="10" fill="${C.blush}" opacity="0.55"/>
  <ellipse cx="354" cy="270" rx="17" ry="10" fill="${C.blush}" opacity="0.55"/>`;

const feet = [222, 290]
  .map((x) => [-12, 0, 12].map((d) => `<ellipse cx="${x + d}" cy="461" rx="8" ry="7" fill="${C.beak}"/>`).join(''))
  .join('');

/** Open eyes. (dx, dy) shifts the gaze; big = surprised. */
const eyesOpen = (dx = 0, dy = 0, big = false) =>
  [200, 312]
    .map((cx) => {
      const cy = 224;
      const ir = big ? 31 : 27;
      return `
      <circle cx="${cx}" cy="${cy}" r="46" fill="#fff"/>
      <circle cx="${cx + dx}" cy="${cy + dy}" r="${ir}" fill="${C.iris}"/>
      <circle cx="${cx + dx}" cy="${cy + dy}" r="${big ? 15 : 15}" fill="${C.pupil}"/>
      <circle cx="${cx + dx - 8}" cy="${cy + dy - 9}" r="6.5" fill="#fff"/>
      <circle cx="${cx + dx + 7}" cy="${cy + dy + 7}" r="3" fill="#fff" opacity="0.85"/>`;
    })
    .join('');

/** ^ ^ happy closed eyes. */
const eyesHappy = [200, 312]
  .map((cx) => `<path d="M${cx - 30} 236 Q${cx} 200 ${cx + 30} 236" stroke="${C.pupil}" stroke-width="10" stroke-linecap="round" fill="none"/>`)
  .join('');

/** Sleeping eyes with lashes. */
const eyesSleep = [200, 312]
  .map(
    (cx) => `
    <path d="M${cx - 28} 224 Q${cx} 246 ${cx + 28} 224" stroke="${C.pupil}" stroke-width="9" stroke-linecap="round" fill="none"/>
    <path d="M${cx - 16} 238 l-5 9 M${cx} 242 l0 10 M${cx + 16} 238 l5 9" stroke="${C.pupil}" stroke-width="4" stroke-linecap="round"/>`,
  )
  .join('');

const brow = (d) => `<path d="${d}" stroke="${C.pupil}" stroke-width="8" stroke-linecap="round" fill="none"/>`;

const WING_L = `M116 250 C78 290 80 370 132 410 C150 360 150 300 116 250 Z`;
const WING_R = `M396 250 C434 290 432 370 380 410 C362 360 362 300 396 250 Z`;
/** Raised wings, drawn in front of the body. */
const WING_R_UP = `M380 304 C424 294 466 242 478 166 C454 172 418 198 392 236 C382 254 376 280 380 304 Z`;
const WING_L_UP = `M132 304 C88 294 46 242 34 166 C58 172 94 198 120 236 C130 254 136 280 132 304 Z`;
const WING_R_MID = `M382 304 C428 304 462 272 478 224 C450 224 418 236 394 254 C382 266 378 286 382 304 Z`;
const WING_L_HEAD = `M132 300 C96 262 96 196 136 150 C146 186 148 230 146 262 C144 278 138 292 132 300 Z`;
const wing = (d) => `<path d="${d}" fill="${C.wing}"/>`;

const bubble = (cx, cy, inner) => `
  <circle cx="${cx}" cy="${cy}" r="42" fill="#fff" stroke="${C.body}" stroke-width="5"/>
  <path d="M${cx - 30} ${cy + 26} L${cx - 44} ${cy + 46} L${cx - 14} ${cy + 36} Z" fill="#fff" stroke="${C.body}" stroke-width="5" stroke-linejoin="round"/>
  <circle cx="${cx}" cy="${cy}" r="39.5" fill="#fff"/>
  ${inner}`;

const bell = `
  <g transform="translate(468 178) rotate(16) scale(0.9)">
    <path d="M-30 -12 Q-44 -30 -38 -48" stroke="${C.goldDark}" stroke-width="5" stroke-linecap="round" fill="none"/>
    <path d="M30 -12 Q44 -30 38 -48" stroke="${C.goldDark}" stroke-width="5" stroke-linecap="round" fill="none"/>
    <circle cx="0" cy="-34" r="7" fill="${C.goldDark}"/>
    <path d="M-26 18 C-26 -10 -16 -28 0 -28 C16 -28 26 -10 26 18 L34 28 L-34 28 Z" fill="${C.gold}" stroke="${C.goldDark}" stroke-width="4" stroke-linejoin="round"/>
    <circle cx="0" cy="36" r="8" fill="${C.goldDark}"/>
    <path d="M-12 -12 Q-14 4 -14 14" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="0.7" fill="none"/>
  </g>`;

const confetti = [
  [86, 120, 18, '#FF8A3D'], [140, 64, -24, '#22C55E'], [424, 70, 30, '#3B82F6'],
  [454, 150, -12, '#EC4899'], [60, 210, 40, '#FFB020'], [470, 236, 12, '#22C55E'],
  [100, 300, -30, '#3B82F6'], [452, 320, 22, '#FF8A3D'],
]
  .map(([x, y, r, c]) => `<rect x="${x - 9}" y="${y - 4}" width="18" height="8" rx="3" fill="${c}" transform="rotate(${r} ${x} ${y})"/>`)
  .join('') +
  [[200, 50, '#EC4899'], [316, 44, '#FFB020'], [40, 150, '#3B82F6'], [484, 190, '#FF8A3D']]
    .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="6" fill="${c}"/>`)
    .join('');

const zzz = `
  <path d="M378 134 h30 l-30 32 h30" stroke="${C.body}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <path d="M424 84 h22 l-22 24 h22" stroke="${C.body}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="0.8"/>
  <path d="M458 46 h15 l-15 16 h15" stroke="${C.body}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="0.6"/>`;

const nightcap = `
  <path d="M196 132 C220 70 300 56 348 92 C370 108 388 132 396 160 C360 136 300 120 230 140 Z" fill="#6E8BFF"/>
  <path d="M190 140 C240 116 320 116 372 138" stroke="#fff" stroke-width="14" stroke-linecap="round" fill="none"/>
  <circle cx="400" cy="166" r="14" fill="#fff"/>`;

const waveLines = `
  <path d="M440 132 Q456 116 480 118" stroke="${C.body}" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.45"/>
  <path d="M446 104 Q470 84 500 90" stroke="${C.body}" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.3"/>`;

// ---------------------------------------------------------------- poses
const owl = ({ eyes, wings, brows = '', extrasBack = '', extrasFront = '', hat = '' }) => `
  ${extrasBack}
  ${shadow}
  ${tufts}
  ${wings[0].includes('C88') || wings[0].includes('C116') ? '' : wings[0]}
  ${body}
  ${belly}
  ${face}
  ${cheeks}
  ${eyes}
  ${brows}
  ${beak}
  ${feet}
  ${wings[0].includes('C88') || wings[0].includes('C116') ? wings[0] : ''}
  ${wings[1]}
  ${hat}
  ${extrasFront}`;

export const POSES = {
  /** Waving hello: welcome / start. */
  hello: owl({
    eyes: eyesOpen(4, 2),
    wings: [wing(WING_L), wing(WING_R_UP)],
    extrasFront: waveLines,
  }),
  /** Ringing a bell: reminders. */
  remind: owl({
    eyes: eyesOpen(6, -4, true),
    brows: brow('M166 166 Q198 150 230 164') + brow('M282 164 Q314 150 346 166'),
    wings: [wing(WING_L), wing(WING_R_MID)],
    extrasFront: bell,
  }),
  /** Celebrating: task done. */
  done: owl({
    eyes: eyesHappy,
    wings: [wing(WING_L_UP), wing(WING_R_UP)],
    extrasBack: confetti,
  }),
  /** Asleep: quiet hours, nothing to do. */
  sleep: owl({ eyes: eyesSleep, wings: [wing(WING_L), wing(WING_R)], extrasFront: zzz, hat: nightcap }),
  /** Puzzled: could not understand the message. */
  confused: owl({
    eyes: eyesOpen(-8, -8),
    brows: brow('M168 172 Q198 168 228 176') + brow('M284 160 Q316 140 346 158'),
    wings: [wing(WING_L_HEAD), wing(WING_R)],
    extrasFront: bubble(
      430,
      96,
      `<path d="M416 86 Q416 68 431 68 Q446 68 446 84 Q446 96 432 102 L432 110" stroke="${C.body}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
       <circle cx="432" cy="124" r="5.5" fill="${C.body}"/>`,
    ),
  }),
  /** Neutral, for the avatar. */
  neutral: owl({ eyes: eyesOpen(0, 2), wings: [wing(WING_L), wing(WING_R)] }),
};

const svgDoc = (inner, bg = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs}${bg}${inner}</svg>`;

const cardBg = `<rect width="512" height="512" rx="56" fill="url(#cardGrad)"/>
  <circle cx="256" cy="290" r="196" fill="#fff" opacity="0.45"/>`;

const render = (svg, size) =>
  new Resvg(svg, { fitTo: { mode: 'width', value: size }, background: 'rgba(0,0,0,0)' }).render().asPng();

// ---------------------------------------------------------------- write
const svgDir = path.join(root, 'assets/mascot');
const pngDir = path.join(root, 'apps/api/assets/mascot');
mkdirSync(svgDir, { recursive: true });
mkdirSync(pngDir, { recursive: true });

for (const [name, inner] of Object.entries(POSES)) {
  const transparent = svgDoc(inner);
  writeFileSync(path.join(svgDir, `${name}.svg`), transparent);
  if (name !== 'neutral') {
    // Telegram card: owl at 86% on a warm background.
    const card = svgDoc(`<g transform="translate(36 30) scale(0.86)">${inner}</g>`, cardBg);
    writeFileSync(path.join(pngDir, `${name}.png`), render(card, 640));
  }
}

// Avatar: circle crop around the head.
const avatar = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs}
  <circle cx="256" cy="256" r="256" fill="url(#avatarGrad)"/>
  <g transform="translate(-4 34) scale(1.02)">${POSES.neutral}</g></svg>`;
writeFileSync(path.join(svgDir, 'avatar.svg'), avatar);
writeFileSync(path.join(pngDir, 'avatar.png'), render(avatar, 640));

// Contact sheet for the README.
const names = ['hello', 'remind', 'done', 'sleep', 'confused'];
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${512 * 6} 512" width="${512 * 6}" height="512">${defs}
  <rect width="${512 * 6}" height="512" fill="#FFF8EA"/>
  <g transform="translate(0 0)"><circle cx="256" cy="256" r="230" fill="url(#avatarGrad)"/><g transform="translate(20 50) scale(0.9)">${POSES.neutral}</g></g>
  ${names.map((n, i) => `<g transform="translate(${512 * (i + 1)} 0)">${POSES[n]}</g>`).join('')}
</svg>`;
writeFileSync(path.join(svgDir, 'sheet.png'), render(sheet, 1800));

console.log(`Mascot written to ${path.relative(root, svgDir)} and ${path.relative(root, pngDir)}`);
