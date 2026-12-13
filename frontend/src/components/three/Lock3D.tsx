import React, { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useReducedMotion } from 'framer-motion';
import { passwordStrength, STRENGTH_COLOR, type Strength } from '../../utils/passwordStrength.js';
import {
  caretAt,
  drawHighlight,
  ellipsize,
  fitText,
  GroundShadow,
  ModelStage,
  MONO,
  roundedFaceGeometry,
  roundedPath,
  roundedShape,
  SANS,
  typedText,
  type TypingHighlight,
  useCanvasTexture,
  useDisposable,
  useFontsReady,
  useTurntable,
} from './shared.js';

/* ------------------------------------------------------------------------
   A login shown as a 3D padlock. Its face is engraved with the site and
   username, and its keyhole and strength bar glow red, amber or green with
   the password's strength. The shackle swings open while the password is
   shown. The password itself is never drawn.

   In the add/edit form the padlock follows the typing: a green box glides to
   the site, username or strength meter, new characters ease in, a caret
   blinks, and each password keystroke makes the keyhole flare.
   ------------------------------------------------------------------------ */

const BODY_W = 2.4;
const BODY_H = 2.0;
const BODY_R = 0.28;
const BODY_D = 0.8;
const BEVEL = 0.08;
const SHACKLE_R = 0.7;
const SHACKLE_TUBE = 0.13;
const LEG = 0.5; // visible straight part of each leg above the body

const TEX_W = 1024;
const TEX_H = Math.round((TEX_W * BODY_H) / BODY_W);

export const siteFromUrl = (url: string, fallback: string) => {
  const raw = (url || '').trim();
  if (!raw) return fallback || 'Login';
  try {
    const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname;
    return host.replace(/^www\./, '') || fallback;
  } catch {
    return raw;
  }
};

/** The parts of the padlock face a form field can point at. */
export type LockField = 'site' | 'username' | 'password';

const FIELD_RECTS: Record<LockField, { x: number; y: number; w: number; h: number }> = {
  site: { x: 226, y: 150, w: TEX_W - 290, h: 82 },
  username: { x: 226, y: 228, w: TEX_W - 290, h: 50 },
  password: { x: 62, y: 614, w: TEX_W - 124, h: 100 },
};

interface LockFx {
  highlight?: TypingHighlight | null;
  pop?: Partial<Record<'site' | 'username', number>>;
  caret?: 'site' | 'username' | null;
  /** 1 right after a password keystroke, easing back to 0. */
  pulse?: number;
}

interface LockFace {
  site: string;
  username: string;
  strength: Strength;
  length: number;
  open: boolean;
}

const drawLockFace = (ctx: CanvasRenderingContext2D, f: LockFace, fx?: LockFx) => {
  const color = STRENGTH_COLOR[f.strength];
  ctx.save();
  ctx.clearRect(0, 0, TEX_W, TEX_H);
  roundedPath(ctx, 0, 0, TEX_W, TEX_H, (BODY_R / BODY_W) * TEX_W);
  ctx.clip();

  // Brushed graphite
  const bg = ctx.createLinearGradient(0, 0, 0, TEX_H);
  bg.addColorStop(0, '#272c2a');
  bg.addColorStop(1, '#151816');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#ffffff';
  for (let y = 0; y < TEX_H; y += 3) ctx.fillRect(0, y, TEX_W, 1);
  ctx.globalAlpha = 1;
  drawHighlight(ctx, fx?.highlight);

  // Header
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(244,244,245,0.5)';
  ctx.font = `500 24px ${MONO}`;
  ctx.fillText('LOGIN', 84, 110);
  ctx.textAlign = 'right';
  ctx.fillStyle = f.open ? color : 'rgba(244,244,245,0.5)';
  ctx.fillText(f.open ? 'OPEN' : 'LOCKED', TEX_W - 84, 110);
  ctx.textAlign = 'left';

  // Site initial tile
  roundedPath(ctx, 84, 150, 128, 128, 26);
  ctx.fillStyle = 'rgba(0,230,91,0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,230,91,0.55)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#00E65B';
  ctx.font = `700 72px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText((f.site[0] || '?').toUpperCase(), 148, 240);
  ctx.textAlign = 'left';

  // Site and username
  ctx.fillStyle = '#f4f4f5';
  fitText(ctx, f.site, '600', 56, SANS, TEX_W - 330);
  const site = ellipsize(ctx, f.site, TEX_W - 330);
  const siteEnd = typedText(ctx, site, 244, 212, site === f.site ? fx?.pop?.site : 1);
  if (fx?.caret === 'site') caretAt(ctx, siteEnd, 212, 52);
  ctx.fillStyle = 'rgba(244,244,245,0.6)';
  ctx.font = `500 30px ${MONO}`;
  if (!f.username) ctx.globalAlpha = 0.5;
  const user = ellipsize(ctx, f.username || 'no username', TEX_W - 330);
  const userEnd = typedText(ctx, user, 244, 262, f.username && user === f.username ? fx?.pop?.username : 1);
  ctx.globalAlpha = 1;
  if (fx?.caret === 'username') caretAt(ctx, f.username ? userEnd : 244, 262, 30);

  // Keyhole with a strength-coloured glow
  const kx = TEX_W / 2;
  const ky = 470;
  const pulse = fx?.pulse ?? 0;
  ctx.shadowColor = color;
  ctx.shadowBlur = 36 + pulse * 60;
  ctx.strokeStyle = color;
  ctx.lineWidth = 6 + pulse * 5;
  ctx.beginPath();
  ctx.arc(kx, ky, 66 + pulse * 10, 0, Math.PI * 2);
  ctx.stroke();
  if (pulse > 0.01) {
    // An outer ring that spreads and fades with each keystroke
    ctx.globalAlpha = pulse * 0.6;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(kx, ky, 66 + (1 - pulse) * 70, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#050605';
  ctx.beginPath();
  ctx.arc(kx, ky - 10, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(kx - 13, ky);
  ctx.lineTo(kx + 13, ky);
  ctx.lineTo(kx + 20, ky + 44);
  ctx.lineTo(kx - 20, ky + 44);
  ctx.closePath();
  ctx.fill();

  // Strength meter
  const label = f.length ? `${f.strength.toUpperCase()} · ${f.length} CHARS` : 'NO PASSWORD';
  ctx.fillStyle = 'rgba(244,244,245,0.55)';
  ctx.font = `500 24px ${MONO}`;
  ctx.fillText('PASSWORD STRENGTH', 84, 650);
  ctx.textAlign = 'right';
  ctx.fillStyle = color;
  ctx.fillText(label, TEX_W - 84, 650);
  ctx.textAlign = 'left';
  const filled = f.length ? { weak: 1, fair: 2, strong: 3 }[f.strength] : 0;
  const segW = (TEX_W - 168 - 32) / 3;
  for (let i = 0; i < 3; i++) {
    roundedPath(ctx, 84 + i * (segW + 16), 678, segW, 16, 8);
    ctx.fillStyle = i < filled ? color : 'rgba(255,255,255,0.1)';
    if (i < filled) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
    }
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  ctx.restore();
};

interface PadlockProps extends LockFace {
  animate: boolean;
  onToggle: () => void;
  focus: LockField | null;
}

const POP_MS = 280;
const PULSE_MS = 450;
const BLINK_MS = 530;

const Padlock: React.FC<PadlockProps> = ({ animate, onToggle, focus, ...face }) => {
  const fontsReady = useFontsReady();
  const group = useRef<THREE.Group>(null);
  const lean = useRef<THREE.Group>(null);
  const shackle = useRef<THREE.Group>(null);

  // Live-typing state, kept in refs so the frame loop can redraw without React renders
  const latest = useRef({ face, focus, animate });
  latest.current = { face, focus, animate };
  const fx = useRef({
    draw: { highlight: null, pop: {}, caret: null, pulse: 0 } as LockFx,
    rect: { ...FIELD_RECTS.site },
    alpha: 0,
    started: {} as Partial<Record<'site' | 'username', number>>,
    pulseAt: -Infinity,
    caretOn: false,
  });
  const prev = useRef({ site: face.site, username: face.username, length: face.length });
  useEffect(() => {
    const p = prev.current;
    const now = performance.now();
    if (animate && face.site.length > p.site.length && face.site.startsWith(p.site)) fx.current.started.site = now;
    if (animate && face.username.length > p.username.length) fx.current.started.username = now;
    if (animate && face.length !== p.length) fx.current.pulseAt = now;
    prev.current = { site: face.site, username: face.username, length: face.length };
  }, [face.site, face.username, face.length, animate]);
  const handlers = useTurntable(group, { baseY: 0, animate, onClick: onToggle, tilt: 0.8 });
  const color = STRENGTH_COLOR[face.strength];

  const bodyGeo = useDisposable(() => {
    const geo = new THREE.ExtrudeGeometry(roundedShape(BODY_W, BODY_H, BODY_R), {
      depth: BODY_D,
      bevelEnabled: true,
      bevelThickness: BEVEL,
      bevelSize: BEVEL,
      bevelSegments: 5,
      curveSegments: 24,
    });
    geo.translate(0, 0, -BODY_D / 2);
    return geo;
  });
  const faceGeo = useDisposable(() => roundedFaceGeometry(BODY_W, BODY_H, BODY_R));
  const arcGeo = useDisposable(() => new THREE.TorusGeometry(SHACKLE_R, SHACKLE_TUBE, 24, 64, Math.PI));
  // Legs run down into the body so they stay attached while the shackle lifts
  const legGeo = useDisposable(() => new THREE.CylinderGeometry(SHACKLE_TUBE, SHACKLE_TUBE, LEG + 0.6, 24));

  const texture = useCanvasTexture(TEX_W, TEX_H, ctx => drawLockFace(ctx, face, fx.current.draw), [
    fontsReady,
    face.site,
    face.username,
    face.strength,
    face.length,
    face.open,
  ]);

  // Open: lift the shackle and swing it around its left leg
  useFrame((_, delta) => {
    const { face: f, focus: field, animate: anim } = latest.current;
    const st = fx.current;
    const now = performance.now();
    let dirty = false;

    // Highlight box glides between the site, username and strength meter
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

    // Newest character easing in
    for (const k of ['site', 'username'] as const) {
      const t0 = st.started[k];
      if (t0 === undefined) continue;
      const p = Math.min(1, (now - t0) / POP_MS);
      st.draw.pop = { ...st.draw.pop, [k]: p };
      dirty = true;
      if (p >= 1) delete st.started[k];
    }

    // Keyhole flare on each password keystroke
    const pt = (now - st.pulseAt) / PULSE_MS;
    const pulse = pt >= 0 && pt < 1 ? 1 - pt : 0;
    if (pulse > 0 || (st.draw.pulse ?? 0) > 0) dirty = true;
    st.draw.pulse = pulse;

    // Blinking caret in the site or username
    const caretField = field === 'site' || field === 'username' ? field : null;
    const caretOn = !!caretField && (!anim || Math.floor(now / BLINK_MS) % 2 === 0);
    const caret = caretOn ? caretField : null;
    if (caret !== st.draw.caret) dirty = true;
    st.draw.caret = caret;
    st.caretOn = caretOn;

    if (dirty) {
      const ctx = (texture.image as HTMLCanvasElement).getContext('2d');
      if (ctx) {
        drawLockFace(ctx, f, st.draw);
        texture.needsUpdate = true;
      }
    }

    // Lean the face slightly toward the field being typed
    const l = lean.current;
    if (l) {
      const rx = target ? -((target.y + target.h / 2) / TEX_H - 0.5) * 0.3 : 0;
      const sc = field ? 1.03 : 1;
      const k = anim ? 6 : 1000;
      l.rotation.x = THREE.MathUtils.damp(l.rotation.x, rx, k, delta);
      l.scale.setScalar(THREE.MathUtils.damp(l.scale.x, sc, k, delta));
    }

    const s = shackle.current;
    if (!s) return;
    s.position.y = THREE.MathUtils.damp(s.position.y, BODY_H / 2 + (face.open ? 0.36 : 0), 8, delta);
    // Positive swings the free leg behind the body, so the face stays visible
    s.rotation.y = THREE.MathUtils.damp(s.rotation.y, face.open ? 1.3 : 0, 6, delta);
  });

  const top = BODY_H / 2;
  return (
    <group ref={group} {...handlers}>
      <group ref={lean}>
      <group position={[0, -0.6, 0]}>
        {/* Shackle, pivoting on its left leg */}
        <group ref={shackle} position={[-SHACKLE_R, top, 0]}>
          <group position={[SHACKLE_R, 0, 0]}>
            <mesh geometry={arcGeo} position={[0, LEG, 0]}>
              <meshPhysicalMaterial color="#d9dde0" metalness={1} roughness={0.2} clearcoat={0.4} />
            </mesh>
            <mesh geometry={legGeo} position={[-SHACKLE_R, LEG / 2 - 0.3, 0]}>
              <meshPhysicalMaterial color="#d9dde0" metalness={1} roughness={0.2} />
            </mesh>
            <mesh geometry={legGeo} position={[SHACKLE_R, LEG / 2 - 0.3, 0]}>
              <meshPhysicalMaterial color="#d9dde0" metalness={1} roughness={0.2} />
            </mesh>
          </group>
        </group>

        {/* Body */}
        <mesh geometry={bodyGeo}>
          <meshPhysicalMaterial color="#1c201e" metalness={0.75} roughness={0.36} clearcoat={0.5} clearcoatRoughness={0.3} />
        </mesh>
        <mesh geometry={faceGeo} position={[0, 0, BODY_D / 2 + BEVEL + 0.002]}>
          <meshPhysicalMaterial map={texture} metalness={0.35} roughness={0.45} clearcoat={0.4} clearcoatRoughness={0.3} />
        </mesh>
        {/* Strength-coloured light spilling from the keyhole */}
        <pointLight position={[0, -0.1, 1.4]} intensity={face.open ? 3 : 1.6} distance={4} color={color} />
      </group>
      </group>
    </group>
  );
};

export interface Lock3DProps {
  title: string;
  url: string;
  username: string;
  password: string;
  /** Open the shackle (follows the "show password" toggle). */
  open?: boolean;
  height?: number;
  /** Form field being typed in, if any: highlighted live on the padlock. */
  focus?: LockField | null;
}

const Lock3D: React.FC<Lock3DProps> = ({ title, url, username, password, open = false, height = 260, focus = null }) => {
  const reduceMotion = useReducedMotion();
  const [isOpen, setOpen] = useState(open);
  useEffect(() => setOpen(open), [open]);

  return (
    <ModelStage height={height} cameraZ={7} hint="Drag to spin · click to open" label="3D padlock for the saved login, coloured by password strength.">
      <Padlock
        site={siteFromUrl(url, title)}
        username={username}
        strength={passwordStrength(password)}
        length={password.length}
        open={isOpen}
        animate={!reduceMotion}
        onToggle={() => setOpen(o => !o)}
        focus={focus}
      />
      <GroundShadow y={-1.85} width={3.6} />
    </ModelStage>
  );
};

export default Lock3D;
