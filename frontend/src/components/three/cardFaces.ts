/* ------------------------------------------------------------------------
   Draws the front and back of a payment card onto 2D canvases, which the
   3D card then uses as textures. Everything is drawn locally from the
   decrypted item; nothing is loaded from the network.
   ------------------------------------------------------------------------ */

import type { TypingHighlight } from './shared.js';
import { caretAt, drawHighlight, fitText, fontSize, MONO, roundedPath, SANS, typedText } from './shared.js';

export const FACE_W = 1024;
export const FACE_H = 646; // ISO/IEC 7810 ID-1 ratio (85.60 x 53.98 mm)
const RADIUS = 46;

export type Network = 'visa' | 'mastercard' | 'amex' | 'discover' | 'card';

export interface CardTheme {
  network: Network;
  label: string; // printed network name (plain text, no logos)
  bg: [string, string]; // face gradient
  ink: string; // main text colour
  muted: string; // label colour
  accent: string; // pattern/accent colour
  edge: string; // colour of the card's edge in 3D
  metalness: number;
}

export interface CardFaceData {
  title: string;
  cardholder: string;
  number: string;
  expiration: string;
  cvc: string;
  revealNumber: boolean;
  revealCvc: boolean;
}

/** The parts of the card a form field can point at. */
export type CardField = 'title' | 'number' | 'holder' | 'expiry' | 'cvc';

/** Where each field sits on its face, in canvas pixels. The CVC is on the back. */
export const FIELD_RECTS: Record<CardField, { x: number; y: number; w: number; h: number }> = {
  title: { x: 50, y: 58, w: 620, h: 64 },
  number: { x: 50, y: 346, w: FACE_W - 100, h: 96 },
  holder: { x: 50, y: 488, w: 664, h: 104 },
  expiry: { x: FACE_W - 282, y: 488, w: 232, h: 104 },
  cvc: { x: 714, y: 236, w: 208, h: 152 },
};

/**
 * Live-typing effects for the add/edit form: a glowing box around the field
 * being typed, the newest character easing in, and a blinking caret.
 */
export interface FaceFx {
  highlight?: TypingHighlight | null;
  /** 0..1 progress of the newest character's entrance, per field (missing = settled). */
  pop?: Partial<Record<CardField, number>>;
  /** Field showing a caret right now (already accounts for blinking). */
  caret?: CardField | null;
}

export const detectNetwork = (raw: string): Network => {
  const n = raw.replace(/\D/g, '');
  if (/^4/.test(n)) return 'visa';
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(n)) return 'mastercard';
  if (/^3[47]/.test(n)) return 'amex';
  if (/^(6011|65|64[4-9])/.test(n)) return 'discover';
  return 'card';
};

const THEMES: Record<Network, CardTheme> = {
  visa: {
    network: 'visa',
    label: 'VISA',
    bg: ['#0b0d0c', '#1d2421'],
    ink: '#f4f4f5',
    muted: 'rgba(244,244,245,0.55)',
    accent: 'rgba(0,230,91,0.22)',
    edge: '#16211c',
    metalness: 0.15,
  },
  mastercard: {
    network: 'mastercard',
    label: 'mastercard',
    bg: ['#161514', '#2f2a26'],
    ink: '#f6f2ee',
    muted: 'rgba(246,242,238,0.55)',
    accent: 'rgba(245,158,11,0.22)',
    edge: '#2a2522',
    metalness: 0.2,
  },
  amex: {
    network: 'amex',
    label: 'AMEX',
    bg: ['#9aa0a6', '#d5d9dd'],
    ink: '#111315',
    muted: 'rgba(17,19,21,0.6)',
    accent: 'rgba(255,255,255,0.35)',
    edge: '#8d9398',
    metalness: 0.45,
  },
  discover: {
    network: 'discover',
    label: 'DISCOVER',
    bg: ['#06241a', '#0e4a31'],
    ink: '#effff6',
    muted: 'rgba(239,255,246,0.55)',
    accent: 'rgba(0,230,91,0.28)',
    edge: '#0b3a27',
    metalness: 0.15,
  },
  card: {
    network: 'card',
    label: 'CARD',
    bg: ['#0e100f', '#232826'],
    ink: '#f4f4f5',
    muted: 'rgba(244,244,245,0.55)',
    accent: 'rgba(0,230,91,0.18)',
    edge: '#1a1f1d',
    metalness: 0.15,
  },
};

export const themeFor = (number: string): CardTheme => THEMES[detectNetwork(number)];

/* ------------------------------ helpers ------------------------------ */

const digitsOnly = (s: string) => s.replace(/\D/g, '');

// Groups digits the way they are embossed: Amex 4-6-5, everything else 4-4-4-4
export const formatNumber = (raw: string, reveal: boolean, network: Network) => {
  const d = digitsOnly(raw);
  if (!d) return network === 'amex' ? '•••• •••••• •••••' : '•••• •••• •••• ••••';
  const shown = reveal ? d : d.replace(/\d(?=\d{4})/g, '•');
  const groups = network === 'amex' ? [4, 6, 5] : [4, 4, 4, 4, 3];
  const out: string[] = [];
  let i = 0;
  for (const g of groups) {
    if (i >= shown.length) break;
    out.push(shown.slice(i, i + g));
    i += g;
  }
  if (i < shown.length) out.push(shown.slice(i));
  return out.join('  ');
};

const background = (ctx: CanvasRenderingContext2D, theme: CardTheme) => {
  roundedPath(ctx, 0, 0, FACE_W, FACE_H, RADIUS);
  ctx.clip();

  const g = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
  g.addColorStop(0, theme.bg[0]);
  g.addColorStop(1, theme.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  // Fine guilloche-style arcs, like the security print on real cards
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    ctx.arc(FACE_W * 1.05, FACE_H * 1.15, 260 + i * 26, Math.PI, Math.PI * 1.5);
    ctx.stroke();
  }

  // Soft light sweep
  const sweep = ctx.createLinearGradient(0, 0, FACE_W, 0);
  sweep.addColorStop(0, 'rgba(255,255,255,0)');
  sweep.addColorStop(0.45, 'rgba(255,255,255,0.06)');
  sweep.addColorStop(0.55, 'rgba(255,255,255,0)');
  ctx.fillStyle = sweep;
  ctx.fillRect(0, 0, FACE_W, FACE_H);
};

const networkMark = (ctx: CanvasRenderingContext2D, theme: CardTheme, x: number, y: number, size: number) => {
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const italic = theme.network === 'visa' ? 'italic ' : '';
  ctx.font = `${italic}700 ${size}px ${SANS}`;
  ctx.fillText(theme.label, x, y);
  ctx.textAlign = 'left';
};

const chip = (ctx: CanvasRenderingContext2D, x: number, y: number) => {
  const w = 128;
  const h = 96;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#e9d9a6');
  g.addColorStop(0.5, '#b9a067');
  g.addColorStop(1, '#efe2b8');
  roundedPath(ctx, x, y, w, h, 16);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(80,60,20,0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(x, y + h / 3);
  ctx.lineTo(x + w * 0.35, y + h / 3);
  ctx.moveTo(x, y + (2 * h) / 3);
  ctx.lineTo(x + w * 0.35, y + (2 * h) / 3);
  ctx.moveTo(x + w, y + h / 3);
  ctx.lineTo(x + w * 0.65, y + h / 3);
  ctx.moveTo(x + w, y + (2 * h) / 3);
  ctx.lineTo(x + w * 0.65, y + (2 * h) / 3);
  ctx.moveTo(x + w * 0.35, y);
  ctx.lineTo(x + w * 0.35, y + h);
  ctx.moveTo(x + w * 0.65, y);
  ctx.lineTo(x + w * 0.65, y + h);
  ctx.stroke();
};

const contactless = (ctx: CanvasRenderingContext2D, x: number, y: number, color: string) => {
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(x, y, 12 + i * 13, -Math.PI / 4, Math.PI / 4);
    ctx.stroke();
  }
};

/* ------------------------------ faces ------------------------------ */

export const drawFront = (ctx: CanvasRenderingContext2D, theme: CardTheme, data: CardFaceData, fx?: FaceFx) => {
  ctx.save();
  ctx.clearRect(0, 0, FACE_W, FACE_H);
  background(ctx, theme);
  drawHighlight(ctx, fx?.highlight);
  const pop = fx?.pop ?? {};

  // Top row: item name and network
  ctx.fillStyle = theme.muted;
  ctx.textBaseline = 'alphabetic';
  const title = (data.title || 'Card').toUpperCase();
  fitText(ctx, title, '600', 30, SANS, 560);
  const titleEnd = typedText(ctx, title, 72, 104, data.title ? pop.title : 1);
  if (fx?.caret === 'title') caretAt(ctx, data.title ? titleEnd : 72, 104, fontSize(ctx));
  networkMark(ctx, theme, FACE_W - 72, 112, theme.network === 'mastercard' ? 52 : 64);

  chip(ctx, 72, 196);
  contactless(ctx, 252, 244, theme.muted);

  // Card number
  ctx.fillStyle = theme.ink;
  const number = formatNumber(data.number, data.revealNumber, theme.network);
  fitText(ctx, number, '500', 64, MONO, FACE_W - 144);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowOffsetY = 2;
  ctx.shadowBlur = 2;
  const numberEnd = typedText(ctx, number, 72, 418, pop.number);
  ctx.shadowColor = 'transparent';
  if (fx?.caret === 'number') caretAt(ctx, digitsOnly(data.number) ? numberEnd : 72, 418, fontSize(ctx));

  // Bottom row: holder and expiry
  ctx.fillStyle = theme.muted;
  ctx.font = `500 20px ${MONO}`;
  ctx.fillText('CARD HOLDER', 72, 520);
  ctx.fillText('EXPIRES', FACE_W - 260, 520);

  ctx.fillStyle = theme.ink;
  const holder = (data.cardholder || 'YOUR NAME').toUpperCase();
  fitText(ctx, holder, '600', 36, SANS, FACE_W - 420);
  if (!data.cardholder) ctx.globalAlpha = 0.45;
  const holderEnd = typedText(ctx, holder, 72, 566, data.cardholder ? pop.holder : 1);
  ctx.globalAlpha = 1;
  if (fx?.caret === 'holder') caretAt(ctx, data.cardholder ? holderEnd : 72, 566, fontSize(ctx));
  ctx.font = `500 36px ${MONO}`;
  if (!data.expiration) ctx.globalAlpha = 0.45;
  const expiryEnd = typedText(ctx, data.expiration || 'MM/YY', FACE_W - 260, 566, data.expiration ? pop.expiry : 1);
  ctx.globalAlpha = 1;
  if (fx?.caret === 'expiry') caretAt(ctx, data.expiration ? expiryEnd : FACE_W - 260, 566, 36);

  ctx.restore();
};

export const drawBack = (ctx: CanvasRenderingContext2D, theme: CardTheme, data: CardFaceData, fx?: FaceFx) => {
  ctx.save();
  ctx.clearRect(0, 0, FACE_W, FACE_H);
  background(ctx, theme);

  // Magnetic stripe
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 70, FACE_W, 118);

  // Signature panel with the security code
  const px = 72;
  const py = 250;
  const pw = 640;
  const ph = 86;
  ctx.fillStyle = '#e9eaec';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 6;
  for (let x = px - ph; x < px + pw; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, py + ph);
    ctx.lineTo(x + ph, py);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(px + pw + 16, py, 180, ph);
  ctx.fillStyle = '#111';
  ctx.font = `600 44px ${MONO}`;
  const cvc = data.cvc ? (data.revealCvc ? data.cvc : '•'.repeat(data.cvc.length)) : '•••';
  // Centred in the white box; drawn left-aligned so the newest character can ease in
  const cvcX = px + pw + 16 + 90 - ctx.measureText(cvc).width / 2;
  if (!data.cvc) ctx.globalAlpha = 0.35;
  const cvcEnd = typedText(ctx, cvc, cvcX, py + 60, data.cvc ? fx?.pop?.cvc : 1);
  ctx.globalAlpha = 1;
  if (fx?.caret === 'cvc') caretAt(ctx, data.cvc ? cvcEnd : cvcX, py + 60, 44);

  ctx.fillStyle = theme.muted;
  ctx.font = `500 18px ${MONO}`;
  ctx.fillText('SECURITY CODE', px + pw + 16, py + ph + 34);

  // Fine print
  ctx.font = `400 22px ${SANS}`;
  ctx.fillText('Stored encrypted in NexLock. Decrypted only on this device.', 72, 470);
  ctx.fillText('Your keys never leave your browser.', 72, 504);

  networkMark(ctx, theme, FACE_W - 72, FACE_H - 64, theme.network === 'mastercard' ? 40 : 48);
  // Drawn last so the glow sits over the white code box
  drawHighlight(ctx, fx?.highlight);
  ctx.restore();
};
