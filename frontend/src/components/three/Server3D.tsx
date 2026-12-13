import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useReducedMotion } from 'framer-motion';
import { ellipsize, GroundShadow, ModelStage, MONO, roundedPath, SANS, useCanvasTexture, useDisposable, useFontsReady, useTurntable } from './shared.js';

/* ------------------------------------------------------------------------
   A server rack for the sign-up card. One bay is empty and glows. The new
   vault hovers in front of it as a drive labelled with the email being
   typed. While the account is created ("storing") the drive lines up with
   the bay and encrypted packets stream into the rack; once the server has
   stored it ("stored") the drive slides home and its light turns solid.

   The sign-in card uses the same rack in red: the vault drive is already in
   its bay, and while the vault unlocks ("reading") its light flickers and
   packets stream back out of the bay.
   ------------------------------------------------------------------------ */

export type ServerPhase = 'idle' | 'storing' | 'stored' | 'reading';
export type ServerAccent = 'green' | 'red';

interface Palette {
  main: THREE.Color;
  css: string;
  rgb: string; // "r,g,b" for rgba()
  labelTop: string;
  labelBottom: string;
  text: string;
  soft: string;
  body: string;
  ledBase: string;
  packet: string;
}

const PALETTES: Record<ServerAccent, Palette> = {
  green: {
    main: new THREE.Color('#00E65B'),
    css: '#00E65B',
    rgb: '0,230,91',
    labelTop: '#0f3a22',
    labelBottom: '#06180e',
    text: '#E8FFF0',
    soft: 'rgba(200,255,220,0.8)',
    body: '#0D2617',
    ledBase: '#0a2a16',
    packet: '#7CFFB0',
  },
  red: {
    main: new THREE.Color('#FF3B4E'),
    css: '#FF3B4E',
    rgb: '255,59,78',
    labelTop: '#3d0d14',
    labelBottom: '#1a0508',
    text: '#FFE8EA',
    soft: 'rgba(255,205,210,0.8)',
    body: '#2A0A0F',
    ledBase: '#2a0a0e',
    packet: '#FF9AA5',
  },
};

const RACK_W = 2.7;
const RACK_H = 3.0;
const RACK_D = 1.7;
const BAY_H = 0.44;
const BAY_GAP = 0.08;
const BAYS = 5;
const EMPTY_BAY = 2; // counted from the top
const DRIVE_W = 2.26;
const DRIVE_H = 0.36;
const DRIVE_D = 1.4;
const AMBER = new THREE.Color('#F59E0B');

const bayY = (i: number) => RACK_H / 2 - 0.24 - BAY_H / 2 - i * (BAY_H + BAY_GAP);

const WALL = 0.12;
/** Top, bottom, sides and back of the rack. */
const SHELL: { pos: [number, number, number]; size: [number, number, number] }[] = [
  { pos: [0, RACK_H / 2 - WALL / 2, 0], size: [RACK_W, WALL, RACK_D] },
  { pos: [0, -RACK_H / 2 + WALL / 2, 0], size: [RACK_W, WALL, RACK_D] },
  { pos: [-RACK_W / 2 + WALL / 2, 0, 0], size: [WALL, RACK_H, RACK_D] },
  { pos: [RACK_W / 2 - WALL / 2, 0, 0], size: [WALL, RACK_H, RACK_D] },
  { pos: [0, 0, -RACK_D / 2 + WALL / 2], size: [RACK_W, RACK_H, WALL] },
];

const LABEL_W = 1024;
const LABEL_H = Math.round((LABEL_W * DRIVE_H) / DRIVE_W);

/** Front of the new vault drive: a lock mark, "VAULT" and the email. */
const drawLabel = (ctx: CanvasRenderingContext2D, email: string, c: Palette) => {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, c.labelTop);
  bg.addColorStop(1, c.labelBottom);
  ctx.fillStyle = bg;
  roundedPath(ctx, 0, 0, w, h, 22);
  ctx.fill();
  ctx.strokeStyle = `rgba(${c.rgb},0.7)`;
  ctx.lineWidth = 6;
  roundedPath(ctx, 3, 3, w - 6, h - 6, 20);
  ctx.stroke();

  // Lock mark
  const cx = 74;
  const cy = h / 2 + 8;
  ctx.strokeStyle = c.css;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, cy - 22, 20, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = c.css;
  roundedPath(ctx, cx - 32, cy - 22, 64, 50, 8);
  ctx.fill();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.text;
  ctx.font = `700 40px ${SANS}`;
  ctx.fillText('VAULT', 132, h / 2 - 22);
  ctx.fillStyle = c.soft;
  ctx.font = `500 30px ${MONO}`;
  ctx.fillText(ellipsize(ctx, email.trim() || 'new vault', w - 420), 132, h / 2 + 24);
  ctx.textAlign = 'right';
  ctx.fillStyle = `rgba(${c.rgb},0.85)`;
  ctx.font = `600 26px ${MONO}`;
  ctx.fillText('AES-256', w - 40, h / 2);
  ctx.textAlign = 'left';
};

/** Front of an occupied bay: vents and a label strip. */
const drawBay = (ctx: CanvasRenderingContext2D) => {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = '#16191A';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#0B0D0C';
  for (let x = 300; x < w - 60; x += 22) ctx.fillRect(x, 26, 10, h - 52);
  ctx.fillStyle = '#2A2F2E';
  roundedPath(ctx, 40, h / 2 - 16, 180, 32, 8);
  ctx.fill();
};

const PACKETS = 48;

interface RackProps {
  phase: ServerPhase;
  email: string;
  animate: boolean;
  accent: ServerAccent;
}

const inBay = (phase: ServerPhase) => phase === 'stored' || phase === 'reading';

const Rack: React.FC<RackProps> = ({ phase, email, animate, accent }) => {
  const c = PALETTES[accent];
  const fontsReady = useFontsReady();
  const group = useRef<THREE.Group>(null);
  const drive = useRef<THREE.Group>(null);
  const driveLed = useRef<THREE.MeshStandardMaterial>(null);
  const slotGlow = useRef<THREE.MeshBasicMaterial>(null);
  const flash = useRef<THREE.PointLight>(null);
  const leds = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const packets = useRef<THREE.Points>(null);
  const handlers = useTurntable(group, { baseY: -0.42, animate, onClick: () => undefined, tilt: 0.6 });

  const driveGeo = useDisposable(() => new THREE.BoxGeometry(DRIVE_W, DRIVE_H, DRIVE_D));
  const faceGeo = useDisposable(() => new THREE.PlaneGeometry(DRIVE_W, DRIVE_H));
  const ledGeo = useDisposable(() => new THREE.CircleGeometry(0.035, 16));
  const slotGeo = useDisposable(() => new THREE.PlaneGeometry(DRIVE_W + 0.06, DRIVE_H + 0.06));
  const packetGeo = useDisposable(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PACKETS * 3), 3));
    return g;
  });
  // Each packet's lane across the bay and its head start along the stream
  const seeds = useMemo(() => Array.from({ length: PACKETS }, (_, i) => ({ x: ((i * 37) % 100) / 100 - 0.5, y: ((i * 61) % 100) / 100 - 0.5, t: (i * 0.618) % 1 })), []);

  const labelTex = useCanvasTexture(LABEL_W, LABEL_H, ctx => drawLabel(ctx, email, c), [fontsReady, email, c]);
  const bayTex = useCanvasTexture(LABEL_W, LABEL_H, drawBay, []);

  const slotY = bayY(EMPTY_BAY);
  const frontZ = RACK_D / 2;
  // Already in the bay on first show (sign-in): no slide and no flash
  const state = useRef({ storedAt: -10, lastPhase: phase });
  const startInBay = useRef(inBay(phase)).current;

  useFrame((s, delta) => {
    const t = s.clock.elapsedTime;
    const st = state.current;
    if (inBay(phase) && !inBay(st.lastPhase)) st.storedAt = t;
    st.lastPhase = phase;

    // Drive: floats out front, lines up with the bay while storing, then slides in
    const d = drive.current;
    if (d) {
      const target =
        phase === 'idle'
          ? { y: slotY + 0.8 + (animate ? Math.sin(t * 1.3) * 0.06 : 0), z: frontZ + 1.25, rx: -0.12 }
          : phase === 'storing'
            ? { y: slotY + (animate ? Math.sin(t * 6) * 0.012 : 0), z: frontZ + 0.95, rx: 0 }
            : { y: slotY, z: 0.02, rx: 0 };
      const speed = animate ? (inBay(phase) ? 5 : 3.2) : 100;
      d.position.y = THREE.MathUtils.damp(d.position.y, target.y, speed, delta);
      d.position.z = THREE.MathUtils.damp(d.position.z, target.z, speed, delta);
      d.rotation.x = THREE.MathUtils.damp(d.rotation.x, target.rx, speed, delta);
    }

    if (driveLed.current) {
      const busy = phase === 'storing' || phase === 'reading';
      const on = phase === 'stored' || !animate ? 1 : busy ? (Math.sin(t * 22) > 0 ? 1 : 0.15) : 0.5 + 0.5 * Math.sin(t * 2.5);
      driveLed.current.emissive.copy(phase === 'idle' ? AMBER : c.main);
      driveLed.current.emissiveIntensity = 0.3 + on * 2.2;
    }

    // Empty bay glows until the drive is in
    if (slotGlow.current) {
      const pulse = animate ? 0.5 + 0.5 * Math.sin(t * (phase === 'storing' ? 8 : 2.2)) : 0.7;
      slotGlow.current.opacity = inBay(phase) ? THREE.MathUtils.damp(slotGlow.current.opacity, 0, 4, delta) : 0.18 + pulse * (phase === 'storing' ? 0.5 : 0.28);
    }

    // Disk-activity lights on the other bays; busier while the vault is written
    leds.current.forEach((m, i) => {
      if (!m) return;
      const busy = phase === 'storing' || phase === 'reading' ? 14 : 3;
      const blink = animate ? (Math.sin(t * busy * (1 + i * 0.37) + i * 1.7) > 0.2 ? 1 : 0.1) : 1;
      m.emissiveIntensity = 0.2 + blink * 1.8;
    });

    // Flash in the rack as the drive locks in
    if (flash.current) {
      const since = t - st.storedAt;
      flash.current.intensity = inBay(phase) && animate ? Math.max(0, 14 * (1 - since / 0.9)) * (since > 0.25 ? 1 : since / 0.25) : 0;
    }

    // Encrypted packets stream from the drive into the bay (or back out while reading)
    const p = packets.current;
    if (p) {
      p.visible = (phase === 'storing' || phase === 'reading') && animate;
      if (p.visible) {
        const pos = packetGeo.getAttribute('position') as THREE.BufferAttribute;
        const fromZ = (d?.position.z ?? frontZ + 1) - DRIVE_D / 2;
        seeds.forEach((sd, i) => {
          const k = (sd.t + t * 1.4) % 1;
          if (phase === 'reading') {
            pos.setXYZ(i, sd.x * (DRIVE_W - 0.3), slotY + sd.y * (DRIVE_H - 0.1), THREE.MathUtils.lerp(frontZ + 0.05, frontZ + 1.6, k));
          } else {
            pos.setXYZ(i, sd.x * (DRIVE_W - 0.3), slotY + sd.y * (DRIVE_H - 0.1), THREE.MathUtils.lerp(fromZ, frontZ - 0.1, k));
          }
        });
        pos.needsUpdate = true;
      }
    }
  });

  const bays = Array.from({ length: BAYS }, (_, i) => i).filter(i => i !== EMPTY_BAY);

  return (
    <group ref={group} {...handlers}>
      {/* Rack shell, open at the front */}
      {SHELL.map((panel, i) => (
        <mesh key={i} position={panel.pos}>
          <boxGeometry args={panel.size} />
          <meshStandardMaterial color="#0E1110" metalness={0.75} roughness={0.38} />
        </mesh>
      ))}

      {bays.map(i => (
        <group key={i} position={[0, bayY(i), 0.02]}>
          <mesh geometry={driveGeo}>
            <meshStandardMaterial color="#1A1D1C" metalness={0.6} roughness={0.45} />
          </mesh>
          <mesh geometry={faceGeo} position={[0, 0, DRIVE_D / 2 + 0.002]}>
            <meshStandardMaterial map={bayTex} metalness={0.4} roughness={0.6} />
          </mesh>
          <mesh geometry={ledGeo} position={[DRIVE_W / 2 - 0.16, 0, DRIVE_D / 2 + 0.006]}>
            <meshStandardMaterial ref={m => (leds.current[i] = m)} color={c.ledBase} emissive={c.main} emissiveIntensity={1.5} />
          </mesh>
        </group>
      ))}

      {/* The empty bay's glowing outline */}
      <mesh geometry={slotGeo} position={[0, slotY, frontZ + 0.004]}>
        <meshBasicMaterial ref={slotGlow} color={c.css} transparent opacity={startInBay ? 0 : 0.3} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>

      {/* The vault drive */}
      <group ref={drive} position={startInBay ? [0, slotY, 0.02] : [0, slotY + 0.8, frontZ + 1.25]}>
        <mesh geometry={driveGeo}>
          <meshStandardMaterial color={c.body} metalness={0.5} roughness={0.4} emissive={c.main} emissiveIntensity={0.08} />
        </mesh>
        <mesh geometry={faceGeo} position={[0, 0, DRIVE_D / 2 + 0.002]}>
          <meshStandardMaterial map={labelTex} emissive="#ffffff" emissiveMap={labelTex} emissiveIntensity={0.35} roughness={0.5} />
        </mesh>
        <mesh geometry={ledGeo} position={[DRIVE_W / 2 - 0.1, -DRIVE_H / 2 + 0.07, DRIVE_D / 2 + 0.006]}>
          <meshStandardMaterial ref={driveLed} color="#111" emissive={AMBER} emissiveIntensity={1} />
        </mesh>
      </group>

      <points ref={packets} geometry={packetGeo} visible={false}>
        <pointsMaterial color={c.packet} size={0.06} transparent opacity={0.9} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>

      <pointLight ref={flash} position={[0, slotY, frontZ + 0.6]} color={c.css} intensity={0} distance={5} />
    </group>
  );
};

interface Server3DProps {
  phase: ServerPhase;
  email: string;
  height?: number;
  /** Camera distance; pull back for tall, narrow spaces. */
  cameraZ?: number;
  /** Highlight colour: green for sign-up, red for sign-in. */
  accent?: ServerAccent;
}

const Server3D: React.FC<Server3DProps> = ({ phase, email, height = 190, cameraZ = 6.9, accent = 'green' }) => {
  const reduceMotion = useReducedMotion();
  const label =
    phase === 'reading'
      ? 'Unlocking your encrypted vault from the server.'
      : phase === 'stored'
      ? 'Your encrypted vault has been stored on the server.'
      : phase === 'storing'
        ? 'Storing your encrypted vault on the server.'
        : 'A server rack with an empty bay for your new vault.';
  return (
    <ModelStage height={height} cameraZ={cameraZ} label={label} accent={PALETTES[accent].css}>
      <Rack phase={phase} email={email} animate={!reduceMotion} accent={accent} />
      <GroundShadow y={-RACK_H / 2 - 0.15} width={4.2} depth={2} />
    </ModelStage>
  );
};

export default Server3D;
