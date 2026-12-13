import React, { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useReducedMotion } from 'framer-motion';
import {
  caretAt,
  drawHighlight,
  ellipsize,
  fitText,
  GroundShadow,
  ModelStage,
  MONO,
  SANS,
  typedText,
  type TypingHighlight,
  useCanvasTexture,
  useDisposable,
  useFontsReady,
  useTurntable,
} from './shared.js';

/* ------------------------------------------------------------------------
   A secure note shown as a small stack of paper with a glowing green seal.
   The top sheet shows the title and the opening lines (the same text the
   note view already shows). Click to lift the top sheet off the stack.

   In the add/edit form the sheet follows the typing: a green box glides to
   the title or the text, new characters ease in, a caret blinks, and while
   writing a long note the text scrolls so the newest lines stay in view.
   ------------------------------------------------------------------------ */

const SHEET_W = 2.3;
const SHEET_H = 2.95;
const CURL = 0.1; // how much the sheet's sides lift
const TEX_W = 1024;
const TEX_H = Math.round((TEX_W * SHEET_H) / SHEET_W);

/** The parts of the sheet a form field can point at. */
export type NoteField = 'title' | 'body';

const FIELD_RECTS: Record<NoteField, { x: number; y: number; w: number; h: number }> = {
  title: { x: 52, y: 132, w: TEX_W - 104, h: 92 },
  body: { x: 92, y: 272, w: TEX_W - 144, h: 560 },
};
const BODY_TOP = 318;
const LINE_H = 52;
// Lines kept in view while typing; older ones scroll off the top
const TYPING_LINES = 10;

interface NoteFx {
  highlight?: TypingHighlight | null;
  pop?: Partial<Record<NoteField, number>>;
  caret?: NoteField | null;
  /** Show the end of the text instead of the start (while typing in it). */
  followEnd?: boolean;
}

const curlAt = (x: number) => CURL * Math.pow((2 * x) / SHEET_W, 2);

// Wraps text into lines that fit a width, keeping the note's own line breaks
const wrapLines = (ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number) => {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxW && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
      if (lines.length >= maxLines) return lines;
    }
    lines.push(ellipsize(ctx, line, maxW));
    if (lines.length >= maxLines) return lines;
  }
  return lines;
};

const drawSheet = (ctx: CanvasRenderingContext2D, title: string, body: string, fx?: NoteFx) => {
  ctx.save();
  ctx.clearRect(0, 0, TEX_W, TEX_H);

  // Paper with faint ruling and a margin line
  ctx.fillStyle = '#ecebe6';
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  ctx.strokeStyle = 'rgba(60,80,70,0.12)';
  ctx.lineWidth = 2;
  for (let y = 330; y < TEX_H - 60; y += 52) {
    ctx.beginPath();
    ctx.moveTo(72, y);
    ctx.lineTo(TEX_W - 72, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,160,70,0.25)';
  ctx.beginPath();
  ctx.moveTo(110, 300);
  ctx.lineTo(110, TEX_H - 60);
  ctx.stroke();
  drawHighlight(ctx, fx?.highlight);

  // Header
  ctx.fillStyle = '#0b7a3e';
  ctx.font = `500 26px ${MONO}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('SECURE NOTE · ENCRYPTED', 72, 112);
  ctx.fillStyle = '#121412';
  fitText(ctx, title || 'Untitled note', '700', 64, SANS, TEX_W - 144);
  const shownTitle = ellipsize(ctx, title || 'Untitled note', TEX_W - 144);
  if (!title) ctx.globalAlpha = 0.4;
  const titleEnd = typedText(ctx, shownTitle, 72, 200, title && shownTitle === title ? fx?.pop?.title : 1);
  ctx.globalAlpha = 1;
  if (fx?.caret === 'title') caretAt(ctx, title ? titleEnd : 72, 200, 58);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(72, 236, TEX_W - 144, 3);

  // Opening lines, fading out toward the bottom
  ctx.fillStyle = '#2b2e2c';
  ctx.font = `400 32px ${SANS}`;
  let lines = wrapLines(ctx, body || 'Empty note', TEX_W - 200, fx?.followEnd ? 400 : 15);
  // While typing, keep the newest lines in view (older ones scroll off the top)
  const scrolled = !!fx?.followEnd && lines.length > TYPING_LINES;
  if (scrolled) lines = lines.slice(-TYPING_LINES);
  if (!body) ctx.globalAlpha = 0.4;
  const lastIndex = lines.length - 1;
  // Ease in only when the last visible line really ends the note
  const lastIsEnd = !!body && !/\s$/.test(body) && body.endsWith(lines[lastIndex] ?? '\u0000');
  let lastEnd = 130;
  lines.forEach((line, i) => {
    if (i === lastIndex) lastEnd = typedText(ctx, line, 130, BODY_TOP + i * LINE_H, lastIsEnd ? fx?.pop?.body : 1);
    else ctx.fillText(line, 130, BODY_TOP + i * LINE_H);
  });
  ctx.globalAlpha = 1;
  if (fx?.caret === 'body') {
    const endsWithBreak = /\n$/.test(body);
    const caretLine = endsWithBreak && !scrolled ? lastIndex + 1 : lastIndex;
    caretAt(ctx, body && !endsWithBreak ? lastEnd : 130, BODY_TOP + Math.max(0, caretLine) * LINE_H, 30);
  }
  if (scrolled) {
    const top = ctx.createLinearGradient(0, BODY_TOP - 40, 0, BODY_TOP + 40);
    top.addColorStop(0, 'rgba(236,235,230,1)');
    top.addColorStop(1, 'rgba(236,235,230,0)');
    ctx.fillStyle = top;
    ctx.fillRect(112, BODY_TOP - 40, TEX_W - 112, 80);
  } else if (!fx?.followEnd) {
    const fade = ctx.createLinearGradient(0, TEX_H * 0.62, 0, TEX_H);
    fade.addColorStop(0, 'rgba(236,235,230,0)');
    fade.addColorStop(1, 'rgba(236,235,230,1)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, TEX_H * 0.62, TEX_W, TEX_H * 0.38);
  }

  // Folded top-right corner
  const c = 110;
  ctx.fillStyle = '#d4d3cd';
  ctx.beginPath();
  ctx.moveTo(TEX_W - c, 0);
  ctx.lineTo(TEX_W, c);
  ctx.lineTo(TEX_W - c, c);
  ctx.closePath();
  ctx.fill();
  // Cut away the corner itself so the page behind shows through
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.moveTo(TEX_W - c, 0);
  ctx.lineTo(TEX_W, 0);
  ctx.lineTo(TEX_W, c);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  ctx.restore();
};

const drawSeal = (ctx: CanvasRenderingContext2D) => {
  const s = 256;
  ctx.clearRect(0, 0, s, s);
  const g = ctx.createRadialGradient(s * 0.4, s * 0.35, 10, s / 2, s / 2, s / 2);
  g.addColorStop(0, '#3dff8c');
  g.addColorStop(1, '#0a8a40');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s / 2 - 22, 0, Math.PI * 2);
  ctx.stroke();
  // Padlock glyph
  ctx.strokeStyle = '#052a14';
  ctx.fillStyle = '#052a14';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(s / 2, 108, 30, Math.PI, 0);
  ctx.stroke();
  ctx.fillRect(s / 2 - 50, 108, 100, 76);
};

// A sheet of paper bent slightly upward at the sides, with UVs across it
const curledSheet = () => {
  const geo = new THREE.PlaneGeometry(SHEET_W, SHEET_H, 32, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, curlAt(pos.getX(i)));
  geo.computeVertexNormals();
  return geo;
};

interface PaperStackProps {
  title: string;
  body: string;
  lifted: boolean;
  animate: boolean;
  onToggle: () => void;
  focus: NoteField | null;
}

const POP_MS = 280;
const BLINK_MS = 530;

const PaperStack: React.FC<PaperStackProps> = ({ title, body, lifted, animate, onToggle, focus }) => {
  const fontsReady = useFontsReady();
  const group = useRef<THREE.Group>(null);
  const lean = useRef<THREE.Group>(null);
  const top = useRef<THREE.Group>(null);

  // Live-typing state, kept in refs so the frame loop can redraw without React renders
  const latest = useRef({ title, body, focus, animate });
  latest.current = { title, body, focus, animate };
  const fx = useRef({
    draw: { highlight: null, pop: {}, caret: null, followEnd: false } as NoteFx,
    rect: { ...FIELD_RECTS.title },
    alpha: 0,
    started: {} as Partial<Record<NoteField, number>>,
  });
  const prev = useRef({ title, body });
  useEffect(() => {
    const now = performance.now();
    if (animate && title.length > prev.current.title.length) fx.current.started.title = now;
    if (animate && body.length > prev.current.body.length) fx.current.started.body = now;
    prev.current = { title, body };
  }, [title, body, animate]);
  const handlers = useTurntable(group, { baseY: 0, animate, onClick: onToggle, tilt: 0.7 });

  const sheetGeo = useDisposable(curledSheet);
  const sealGeo = useDisposable(() => new THREE.CylinderGeometry(0.3, 0.3, 0.05, 48));
  const sealFaceGeo = useDisposable(() => new THREE.CircleGeometry(0.3, 48));

  const texture = useCanvasTexture(TEX_W, TEX_H, ctx => drawSheet(ctx, title, body, fx.current.draw), [fontsReady, title, body]);
  const sealTexture = useCanvasTexture(256, 256, drawSeal, []);

  // Lift the top sheet up and toward the viewer
  useFrame((_, delta) => {
    const { title: ti, body: bo, focus: field, animate: anim } = latest.current;
    const st = fx.current;
    const now = performance.now();
    let dirty = false;

    // Highlight box glides between the title and the text
    const target = field ? FIELD_RECTS[field] : null;
    if (target) {
      if (st.alpha < 0.05 || !anim) Object.assign(st.rect, target);
      for (const k of ['x', 'y', 'w', 'h'] as const) {
        const next = THREE.MathUtils.damp(st.rect[k], target[k], 14, delta);
        const done = Math.abs(next - target[k]) <= 0.3;
        if (!done) dirty = true;
        st.rect[k] = done ? target[k] : next;
      }
    }
    const goal = target ? 1 : 0;
    const a = anim ? THREE.MathUtils.damp(st.alpha, goal, 10, delta) : goal;
    if (Math.abs(a - st.alpha) > 0.002) dirty = true;
    st.alpha = Math.abs(a - goal) < 0.004 ? goal : a;
    st.draw.highlight = st.alpha > 0 ? { ...st.rect, alpha: st.alpha } : null;

    const followEnd = field === 'body';
    if (followEnd !== st.draw.followEnd) dirty = true;
    st.draw.followEnd = followEnd;

    // Newest character easing in
    for (const k of ['title', 'body'] as const) {
      const t0 = st.started[k];
      if (t0 === undefined) continue;
      const p = Math.min(1, (now - t0) / POP_MS);
      st.draw.pop = { ...st.draw.pop, [k]: p };
      dirty = true;
      if (p >= 1) delete st.started[k];
    }

    // Blinking caret
    const caret = field && (!anim || Math.floor(now / BLINK_MS) % 2 === 0) ? field : null;
    if (caret !== st.draw.caret) dirty = true;
    st.draw.caret = caret;

    if (dirty) {
      const ctx = (texture.image as HTMLCanvasElement).getContext('2d');
      if (ctx) {
        drawSheet(ctx, ti, bo, st.draw);
        texture.needsUpdate = true;
      }
    }

    // Lean the sheet slightly toward the field being typed
    const l = lean.current;
    if (l) {
      const rx = target ? -((target.y + target.h / 2) / TEX_H - 0.5) * 0.3 : 0;
      const sc = field ? 1.03 : 1;
      const k = anim ? 6 : 1000;
      l.rotation.x = THREE.MathUtils.damp(l.rotation.x, rx, k, delta);
      l.scale.setScalar(THREE.MathUtils.damp(l.scale.x, sc, k, delta));
    }

    const t = top.current;
    if (!t) return;
    t.position.y = THREE.MathUtils.damp(t.position.y, lifted ? 0.45 : 0, 7, delta);
    t.position.z = THREE.MathUtils.damp(t.position.z, lifted ? 0.35 : 0, 7, delta);
    t.rotation.x = THREE.MathUtils.damp(t.rotation.x, lifted ? -0.12 : 0, 7, delta);
    t.rotation.z = THREE.MathUtils.damp(t.rotation.z, lifted ? 0.05 : 0, 7, delta);
  });

  const sealX = SHEET_W / 2 - 0.42;
  const sealY = -SHEET_H / 2 + 0.42;
  const sealZ = curlAt(sealX) + 0.03;

  return (
    <group ref={group} {...handlers}>
      <group ref={lean}>
      {/* Sheets underneath, slightly fanned */}
      {[
        { z: -0.09, rot: -0.07, x: -0.06, color: '#bdbcb6' },
        { z: -0.045, rot: 0.045, x: 0.05, color: '#d2d1cb' },
      ].map((s, i) => (
        <mesh key={i} geometry={sheetGeo} position={[s.x, -0.03, s.z]} rotation={[0, 0, s.rot]}>
          <meshStandardMaterial color={s.color} roughness={0.9} side={THREE.DoubleSide} />
        </mesh>
      ))}

      {/* Top sheet with the note and its seal */}
      <group ref={top}>
        <mesh geometry={sheetGeo}>
          <meshStandardMaterial map={texture} roughness={0.85} side={THREE.DoubleSide} alphaTest={0.5} />
        </mesh>
        <group position={[sealX, sealY, sealZ]}>
          <mesh geometry={sealGeo} rotation={[Math.PI / 2, 0, 0]}>
            <meshPhysicalMaterial color="#0e7a3f" emissive="#00E65B" emissiveIntensity={0.35} metalness={0.4} roughness={0.3} clearcoat={1} />
          </mesh>
          <mesh geometry={sealFaceGeo} position={[0, 0, 0.026]}>
            <meshStandardMaterial map={sealTexture} emissive="#00E65B" emissiveIntensity={0.15} roughness={0.35} />
          </mesh>
        </group>
      </group>
      </group>
    </group>
  );
};

export interface Note3DProps {
  title: string;
  body: string;
  height?: number;
  /** Form field being typed in, if any: highlighted live on the sheet. */
  focus?: NoteField | null;
}

const Note3D: React.FC<Note3DProps> = ({ title, body, height = 280, focus = null }) => {
  const reduceMotion = useReducedMotion();
  const [lifted, setLifted] = useState(false);

  return (
    <ModelStage height={height} cameraZ={6} hint="Drag to spin · click to lift" label="3D preview of the secure note as a sealed paper stack.">
      <PaperStack title={title} body={body} lifted={lifted} animate={!reduceMotion} onToggle={() => setLifted(l => !l)} focus={focus} />
      <GroundShadow y={-1.85} width={3.2} />
    </ModelStage>
  );
};

export default Note3D;
