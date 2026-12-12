import React, { useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useReducedMotion } from 'framer-motion';
import {
  ellipsize,
  fitText,
  GroundShadow,
  ModelStage,
  MONO,
  SANS,
  useCanvasTexture,
  useDisposable,
  useFontsReady,
  useTurntable,
} from './shared.js';

/* ------------------------------------------------------------------------
   A secure note shown as a small stack of paper with a glowing green seal.
   The top sheet shows the title and the opening lines (the same text the
   note view already shows). Click to lift the top sheet off the stack.
   ------------------------------------------------------------------------ */

const SHEET_W = 2.3;
const SHEET_H = 2.95;
const CURL = 0.1; // how much the sheet's sides lift
const TEX_W = 1024;
const TEX_H = Math.round((TEX_W * SHEET_H) / SHEET_W);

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

const drawSheet = (ctx: CanvasRenderingContext2D, title: string, body: string) => {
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

  // Header
  ctx.fillStyle = '#0b7a3e';
  ctx.font = `500 26px ${MONO}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('SECURE NOTE · ENCRYPTED', 72, 112);
  ctx.fillStyle = '#121412';
  fitText(ctx, title || 'Untitled note', '700', 64, SANS, TEX_W - 144);
  ctx.fillText(ellipsize(ctx, title || 'Untitled note', TEX_W - 144), 72, 200);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(72, 236, TEX_W - 144, 3);

  // Opening lines, fading out toward the bottom
  ctx.fillStyle = '#2b2e2c';
  ctx.font = `400 32px ${SANS}`;
  const lines = wrapLines(ctx, body || 'Empty note', TEX_W - 200, 15);
  lines.forEach((line, i) => ctx.fillText(line, 130, 318 + i * 52));
  const fade = ctx.createLinearGradient(0, TEX_H * 0.62, 0, TEX_H);
  fade.addColorStop(0, 'rgba(236,235,230,0)');
  fade.addColorStop(1, 'rgba(236,235,230,1)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, TEX_H * 0.62, TEX_W, TEX_H * 0.38);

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
}

const PaperStack: React.FC<PaperStackProps> = ({ title, body, lifted, animate, onToggle }) => {
  const fontsReady = useFontsReady();
  const group = useRef<THREE.Group>(null);
  const top = useRef<THREE.Group>(null);
  const handlers = useTurntable(group, { baseY: 0, animate, onClick: onToggle, tilt: 0.7 });

  const sheetGeo = useDisposable(curledSheet);
  const sealGeo = useDisposable(() => new THREE.CylinderGeometry(0.3, 0.3, 0.05, 48));
  const sealFaceGeo = useDisposable(() => new THREE.CircleGeometry(0.3, 48));

  const texture = useCanvasTexture(TEX_W, TEX_H, ctx => drawSheet(ctx, title, body), [fontsReady, title, body]);
  const sealTexture = useCanvasTexture(256, 256, drawSeal, []);

  // Lift the top sheet up and toward the viewer
  useFrame((_, delta) => {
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
  );
};

export interface Note3DProps {
  title: string;
  body: string;
  height?: number;
}

const Note3D: React.FC<Note3DProps> = ({ title, body, height = 280 }) => {
  const reduceMotion = useReducedMotion();
  const [lifted, setLifted] = useState(false);

  return (
    <ModelStage height={height} cameraZ={6} hint="Drag to spin · click to lift" label="3D preview of the secure note as a sealed paper stack.">
      <PaperStack title={title} body={body} lifted={lifted} animate={!reduceMotion} onToggle={() => setLifted(l => !l)} />
      <GroundShadow y={-1.85} width={3.2} />
    </ModelStage>
  );
};

export default Note3D;
