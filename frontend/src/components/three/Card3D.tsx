import React, { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useReducedMotion } from 'framer-motion';
import {
  drawBack,
  drawFront,
  FACE_H,
  FACE_W,
  FIELD_RECTS,
  themeFor,
  type CardFaceData,
  type CardField,
  type FaceFx,
} from './cardFaces.js';
import {
  GroundShadow,
  ModelStage,
  roundedFaceGeometry,
  roundedShape,
  useCanvasTexture,
  useDisposable,
  useFontsReady,
  useTurntable,
} from './shared.js';

/* ------------------------------------------------------------------------
   A payment card rendered in 3D with three.js. The faces are drawn from the
   decrypted item onto canvases; the number and CVC stay masked unless the
   user reveals them. Drag to spin, click to flip, and the card tilts toward
   the pointer.

   In the add/edit form the card follows the typing: a green box glides to
   the field being typed, each new character eases in, a caret blinks, and
   the card leans slightly toward that field.
   ------------------------------------------------------------------------ */

// Real card proportions, in scene units
const CARD_W = 3.37;
const CARD_H = 2.125;
const CARD_R = 0.12;
const DEPTH = 0.024;
const BEVEL = 0.006;

interface CardModelProps {
  data: CardFaceData;
  flipped: boolean;
  onFlip: () => void;
  animate: boolean;
  focus: CardField | null;
}

const POP_MS = 280;
const BLINK_MS = 530;
const FIELDS: CardField[] = ['title', 'number', 'holder', 'expiry', 'cvc'];
const valueOf = (d: CardFaceData, f: CardField) =>
  f === 'title' ? d.title : f === 'number' ? d.number : f === 'holder' ? d.cardholder : f === 'expiry' ? d.expiration : d.cvc;

const CardModel: React.FC<CardModelProps> = ({ data, flipped, onFlip, animate, focus }) => {
  const fontsReady = useFontsReady();
  const theme = themeFor(data.number);
  const group = useRef<THREE.Group>(null);
  const lean = useRef<THREE.Group>(null);
  const handlers = useTurntable(group, { baseY: flipped ? Math.PI : 0, animate, onClick: onFlip });

  // Live-typing state, kept in refs so the frame loop can redraw without React renders
  const latest = useRef({ data, theme, focus, animate });
  latest.current = { data, theme, focus, animate };
  const fx = useRef({
    front: { highlight: null, pop: {}, caret: null } as FaceFx,
    back: { highlight: null, pop: {}, caret: null } as FaceFx,
    rect: { ...FIELD_RECTS.number },
    frontAlpha: 0,
    backAlpha: 0,
    started: {} as Partial<Record<CardField, number>>,
    caretOn: false,
  });

  // Note when a field gains a character, to ease that character in
  const prev = useRef<Record<CardField, string>>({ title: '', number: '', holder: '', expiry: '', cvc: '' });
  useEffect(() => {
    for (const f of FIELDS) {
      const v = valueOf(data, f) || '';
      if (v.length > prev.current[f].length && animate) fx.current.started[f] = performance.now();
      prev.current[f] = v;
    }
  }, [data.title, data.number, data.cardholder, data.expiration, data.cvc, animate]); // eslint-disable-line react-hooks/exhaustive-deps

  const bodyGeo = useDisposable(() => {
    const geo = new THREE.ExtrudeGeometry(roundedShape(CARD_W, CARD_H, CARD_R), {
      depth: DEPTH,
      bevelEnabled: true,
      bevelThickness: BEVEL,
      bevelSize: BEVEL,
      bevelSegments: 3,
      curveSegments: 24,
    });
    geo.translate(0, 0, -DEPTH / 2);
    return geo;
  });
  const faceGeo = useDisposable(() => roundedFaceGeometry(CARD_W, CARD_H, CARD_R));

  const deps = [fontsReady, data.title, data.cardholder, data.number, data.expiration, data.cvc, data.revealNumber, data.revealCvc];
  const front = useCanvasTexture(FACE_W, FACE_H, ctx => drawFront(ctx, theme, data, fx.current.front), deps);
  const back = useCanvasTexture(FACE_W, FACE_H, ctx => drawBack(ctx, theme, data, fx.current.back), deps);

  useFrame((_, delta) => {
    const { data: d, theme: th, focus: f, animate: anim } = latest.current;
    const s = fx.current;
    const now = performance.now();
    let dirtyFront = false;
    let dirtyBack = false;

    // Highlight box on the front glides between fields; the CVC one fades in on the back
    const target = f && f !== 'cvc' ? FIELD_RECTS[f] : null;
    if (target) {
      if (s.frontAlpha < 0.05 || !anim) Object.assign(s.rect, target);
      for (const k of ['x', 'y', 'w', 'h'] as const) {
        const next = THREE.MathUtils.damp(s.rect[k], target[k], 14, delta);
        if (Math.abs(next - target[k]) > 0.3) dirtyFront = true;
        s.rect[k] = Math.abs(next - target[k]) > 0.3 ? next : target[k];
      }
    }
    const fa = anim ? THREE.MathUtils.damp(s.frontAlpha, target ? 1 : 0, 10, delta) : target ? 1 : 0;
    if (Math.abs(fa - s.frontAlpha) > 0.002) dirtyFront = true;
    s.frontAlpha = Math.abs(fa - (target ? 1 : 0)) < 0.004 ? (target ? 1 : 0) : fa;
    const backOn = f === 'cvc';
    const ba = anim ? THREE.MathUtils.damp(s.backAlpha, backOn ? 1 : 0, 10, delta) : backOn ? 1 : 0;
    if (Math.abs(ba - s.backAlpha) > 0.002) dirtyBack = true;
    s.backAlpha = Math.abs(ba - (backOn ? 1 : 0)) < 0.004 ? (backOn ? 1 : 0) : ba;
    s.front.highlight = s.frontAlpha > 0 ? { ...s.rect, alpha: s.frontAlpha } : null;
    s.back.highlight = s.backAlpha > 0 ? { ...FIELD_RECTS.cvc, alpha: s.backAlpha } : null;

    // Newest character easing in
    for (const field of FIELDS) {
      const t0 = s.started[field];
      if (t0 === undefined) continue;
      const p = Math.min(1, (now - t0) / POP_MS);
      const face = field === 'cvc' ? s.back : s.front;
      face.pop = { ...face.pop, [field]: p };
      if (field === 'cvc') dirtyBack = true;
      else dirtyFront = true;
      if (p >= 1) delete s.started[field];
    }

    // Blinking caret in the focused field
    const caretOn = !!f && (!anim || Math.floor(now / BLINK_MS) % 2 === 0);
    const caret = caretOn ? f : null;
    if (caretOn !== s.caretOn || (f === 'cvc' ? s.back.caret !== caret : s.front.caret !== caret)) {
      dirtyFront = true;
      dirtyBack = true;
    }
    s.caretOn = caretOn;
    s.front.caret = caret && caret !== 'cvc' ? caret : null;
    s.back.caret = caret === 'cvc' ? caret : null;

    if (dirtyFront) {
      const ctx = (front.image as HTMLCanvasElement).getContext('2d');
      if (ctx) {
        drawFront(ctx, th, d, s.front);
        front.needsUpdate = true;
      }
    }
    if (dirtyBack) {
      const ctx = (back.image as HTMLCanvasElement).getContext('2d');
      if (ctx) {
        drawBack(ctx, th, d, s.back);
        back.needsUpdate = true;
      }
    }

    // Lean the front slightly toward the field being typed
    const l = lean.current;
    if (l) {
      const r = target ?? null;
      const ry = r ? (0.5 - (r.x + r.w / 2) / FACE_W) * 0.3 : 0;
      const rx = r ? -((r.y + r.h / 2) / FACE_H - 0.5) * 0.25 : 0;
      const sc = f ? 1.03 : 1;
      const k = anim ? 6 : 1000;
      l.rotation.y = THREE.MathUtils.damp(l.rotation.y, ry, k, delta);
      l.rotation.x = THREE.MathUtils.damp(l.rotation.x, rx, k, delta);
      l.scale.setScalar(THREE.MathUtils.damp(l.scale.x, sc, k, delta));
    }
  });

  const faceZ = DEPTH / 2 + BEVEL + 0.0008;

  return (
    <group ref={group} {...handlers}>
      <group ref={lean}>
      <mesh geometry={bodyGeo}>
        <meshPhysicalMaterial color={theme.edge} metalness={0.6} roughness={0.35} clearcoat={1} clearcoatRoughness={0.2} />
      </mesh>
      <mesh geometry={faceGeo} position={[0, 0, faceZ]}>
        <meshPhysicalMaterial map={front} metalness={theme.metalness} roughness={0.38} clearcoat={0.6} clearcoatRoughness={0.28} />
      </mesh>
      <mesh geometry={faceGeo} position={[0, 0, -faceZ]} rotation={[0, Math.PI, 0]}>
        <meshPhysicalMaterial map={back} metalness={theme.metalness} roughness={0.42} clearcoat={0.6} clearcoatRoughness={0.3} />
      </mesh>
      </group>
    </group>
  );
};

export interface Card3DProps extends CardFaceData {
  /** Show the back (CVC side). The user can still flip it by clicking. */
  showBack?: boolean;
  height?: number;
  /** Form field being typed in, if any: highlighted live on the card. */
  focus?: CardField | null;
}

const Card3D: React.FC<Card3DProps> = ({ showBack = false, height = 260, focus = null, ...data }) => {
  const reduceMotion = useReducedMotion();
  const [flipped, setFlipped] = useState(showBack);
  useEffect(() => setFlipped(showBack), [showBack]);

  return (
    <ModelStage height={height} cameraZ={4.7} hint="Drag to spin · click to flip" label="3D preview of the saved card. Click to flip.">
      <CardModel data={data} flipped={flipped} onFlip={() => setFlipped(f => !f)} animate={!reduceMotion} focus={focus} />
      <GroundShadow y={-1.3} width={4.2} />
    </ModelStage>
  );
};

export default Card3D;
