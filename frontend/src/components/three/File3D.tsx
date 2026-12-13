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
   An encrypted file shown as a dark glass folder with a document tucked
   inside. The front of the folder carries the lock and the cipher; the
   document shows the file name, size, type and the start of its SHA-256
   fingerprint (the same details the file view already shows). Click to
   slide the document out of the folder. The file's contents are never drawn.

   In the add/edit form the folder follows along: typing the name lifts the
   document out with a green box, easing letters and a caret on its title;
   hovering or dragging over the drop zone opens the flap; and picking a file
   drops the new document into the folder as the lock flares.
   ------------------------------------------------------------------------ */

const FOLDER_W = 3.0;
const FOLDER_H = 2.2;
const FOLDER_R = 0.1;
const TAB_W = 1.05;
const TAB_H = 0.24;
const FRONT_H = 1.86;
const DEPTH = 0.04;

const DOC_W = 2.6;
const DOC_H = 2.0;
const DOC_R = 0.05;
const DOC_TEX_W = 1024;
const DOC_TEX_H = Math.round((DOC_TEX_W * DOC_H) / DOC_W);

const FRONT_TEX_W = 1024;
const FRONT_TEX_H = Math.round((FRONT_TEX_W * FRONT_H) / FOLDER_W);

const SKY = '#38bdf8';
const GREEN = '#00E65B';

/** "report.final.pdf" -> "PDF"; falls back to the MIME subtype. */
const extensionOf = (fileName: string, mimeType: string) => {
  const dot = fileName.lastIndexOf('.');
  const ext = dot > 0 ? fileName.slice(dot + 1) : mimeType.split('/')[1] || '';
  return (ext || 'FILE').slice(0, 4).toUpperCase();
};

const sizeLabel = (bytes: number) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// Folder back: a rounded panel with a tab on the top-left
const folderBackShape = () => {
  const w = FOLDER_W;
  const h = FOLDER_H;
  const r = FOLDER_R;
  const x = -w / 2;
  const y = -h / 2;
  const top = y + h;
  const s = new THREE.Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, top - r);
  s.quadraticCurveTo(x + w, top, x + w - r, top);
  s.lineTo(x + TAB_W + 0.12, top);
  s.quadraticCurveTo(x + TAB_W, top, x + TAB_W - 0.06, top + TAB_H * 0.5);
  s.quadraticCurveTo(x + TAB_W - 0.12, top + TAB_H, x + TAB_W - 0.24, top + TAB_H);
  s.lineTo(x + r, top + TAB_H);
  s.quadraticCurveTo(x, top + TAB_H, x, top + TAB_H - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
};

const extrude = (shape: THREE.Shape) => {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
    curveSegments: 20,
  });
  geo.translate(0, 0, -DEPTH / 2);
  return geo;
};

/** The form fields the folder reacts to: the item name, and the file drop zone. */
export type FileField = 'title' | 'file';

const TITLE_RECT = { x: 266, y: 118, w: DOC_TEX_W - 322, h: 74 };

interface DocFx {
  highlight?: TypingHighlight | null;
  pop?: number;
  caret?: boolean;
}

interface FileFaceData {
  title: string;
  fileName: string;
  size: number;
  mimeType: string;
  sha256: string;
}

const drawDocument = (ctx: CanvasRenderingContext2D, d: FileFaceData, fx?: DocFx) => {
  const W = DOC_TEX_W;
  const H = DOC_TEX_H;
  const pad = 72;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#eef1f2';
  ctx.fillRect(0, 0, W, H);
  drawHighlight(ctx, fx?.highlight);

  // Extension tile
  const ext = extensionOf(d.fileName, d.mimeType);
  ctx.fillStyle = '#0c4a6e';
  roundedPath(ctx, pad, 70, 170, 170, 22);
  ctx.fill();
  ctx.fillStyle = '#e0f2fe';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitText(ctx, ext, '700', 56, SANS, 140);
  ctx.fillText(ext, pad + 85, 157);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Name and details beside the tile
  const textX = pad + 210;
  const textW = W - textX - pad;
  ctx.fillStyle = '#0369a1';
  ctx.font = `500 24px ${MONO}`;
  ctx.fillText('ENCRYPTED FILE', textX, 108);
  ctx.fillStyle = '#121414';
  const titleText = d.title || d.fileName || 'Untitled file';
  fitText(ctx, titleText, '700', 54, SANS, textW);
  const shownTitle = ellipsize(ctx, titleText, textW);
  if (!d.title) ctx.globalAlpha = 0.45;
  const titleEnd = typedText(ctx, shownTitle, textX, 172, d.title && shownTitle === d.title ? fx?.pop : 1);
  ctx.globalAlpha = 1;
  if (fx?.caret) caretAt(ctx, d.title ? titleEnd : textX, 172, 50);
  ctx.fillStyle = '#4b5557';
  ctx.font = `400 30px ${SANS}`;
  const meta = [d.fileName && d.fileName !== d.title ? d.fileName : '', sizeLabel(d.size)].filter(Boolean).join(' · ');
  ctx.fillText(ellipsize(ctx, meta || d.mimeType || 'No file chosen yet', textW), textX, 222);

  ctx.fillStyle = 'rgba(0,0,0,0.1)';
  ctx.fillRect(pad, 280, W - pad * 2, 3);

  // Fingerprint
  ctx.fillStyle = '#6b7678';
  ctx.font = `500 22px ${MONO}`;
  ctx.fillText('SHA-256 FINGERPRINT', pad, 340);
  ctx.fillStyle = '#1f2a2c';
  ctx.font = `500 34px ${MONO}`;
  const hash = d.sha256 ? `${d.sha256.slice(0, 16)}…` : 'set when uploaded';
  ctx.fillText(hash, pad, 392);

  // Content stand-in: grey bars, never the real contents
  ctx.fillStyle = 'rgba(30,50,55,0.1)';
  const widths = [0.92, 0.84, 0.9, 0.62, 0.88, 0.76];
  widths.forEach((f, i) => {
    roundedPath(ctx, pad, 450 + i * 46, (W - pad * 2) * f, 20, 10);
    ctx.fill();
  });

  ctx.restore();
};

/** `pulse` is 1 right after a file is picked, easing back to 0; `ready` outlines the flap. */
const drawFront = (ctx: CanvasRenderingContext2D, d: FileFaceData, pulse = 0, ready = 0) => {
  const W = FRONT_TEX_W;
  const H = FRONT_TEX_H;
  ctx.save();
  ctx.clearRect(0, 0, W, H);

  // Smoked sky glass
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(14,60,84,0.92)');
  g.addColorStop(1, 'rgba(6,22,32,0.96)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(56,189,248,0.35)';
  ctx.lineWidth = 4;
  roundedPath(ctx, 18, 18, W - 36, H - 36, 26);
  ctx.stroke();

  // Padlock glyph in a glowing ring
  const cx = 150;
  const cy = H - 150;
  ctx.fillStyle = `rgba(0,230,91,${0.14 + pulse * 0.3})`;
  ctx.beginPath();
  ctx.arc(cx, cy, 82, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 6 + pulse * 4;
  ctx.shadowColor = GREEN;
  ctx.shadowBlur = pulse * 50;
  ctx.beginPath();
  ctx.arc(cx, cy, 82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  if (pulse > 0.01) {
    // A ring that spreads and fades as the file is sealed
    ctx.globalAlpha = pulse * 0.7;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 82 + (1 - pulse) * 90, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = GREEN;
  ctx.fillStyle = GREEN;
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(cx, cy - 14, 24, Math.PI, 0);
  ctx.stroke();
  ctx.fillRect(cx - 38, cy - 14, 76, 56);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e0f2fe';
  ctx.font = `600 44px ${SANS}`;
  ctx.fillText('Sealed on your device', 270, H - 162);
  ctx.fillStyle = 'rgba(186,230,253,0.7)';
  ctx.font = `500 26px ${MONO}`;
  ctx.fillText(`AES-256-GCM · ${extensionOf(d.fileName, d.mimeType)}`, 270, H - 112);
  drawHighlight(ctx, ready > 0 ? { x: 14, y: 14, w: W - 28, h: H - 28, alpha: ready } : null);

  ctx.restore();
};

interface FolderProps {
  data: FileFaceData;
  open: boolean;
  animate: boolean;
  onToggle: () => void;
  focus: FileField | null;
}

const POP_MS = 280;
const PULSE_MS = 900;
const BLINK_MS = 530;

const Folder: React.FC<FolderProps> = ({ data, open, animate, onToggle, focus }) => {
  const fontsReady = useFontsReady();
  const group = useRef<THREE.Group>(null);
  const lean = useRef<THREE.Group>(null);
  const doc = useRef<THREE.Group>(null);
  const front = useRef<THREE.Group>(null);

  // Live-typing state, kept in refs so the frame loop can redraw without React renders
  const latest = useRef({ data, focus, animate, open });
  latest.current = { data, focus, animate, open };
  const fx = useRef({
    doc: { highlight: null, pop: 1, caret: false } as DocFx,
    alpha: 0,
    readyAlpha: 0,
    popAt: -Infinity,
    pulseAt: -Infinity,
    pulse: 0,
  });
  const prev = useRef({ title: data.title, fileName: data.fileName, size: data.size });
  useEffect(() => {
    const p = prev.current;
    const now = performance.now();
    if (animate && data.title.length > p.title.length) fx.current.popAt = now;
    // A new file was picked: drop the document in from above and flare the lock
    if (data.fileName && (data.fileName !== p.fileName || data.size !== p.size)) {
      fx.current.pulseAt = animate ? now : -Infinity;
      if (animate && doc.current) doc.current.position.y = 2.4;
    }
    prev.current = { title: data.title, fileName: data.fileName, size: data.size };
  }, [data.title, data.fileName, data.size, animate]);
  const handlers = useTurntable(group, { baseY: 0, animate, onClick: onToggle, tilt: 0.7 });

  const backGeo = useDisposable(() => extrude(folderBackShape()));
  const frontGeo = useDisposable(() => extrude(roundedShape(FOLDER_W, FRONT_H, FOLDER_R)));
  const frontFaceGeo = useDisposable(() => roundedFaceGeometry(FOLDER_W, FRONT_H, FOLDER_R));
  const docGeo = useDisposable(() => roundedFaceGeometry(DOC_W, DOC_H, DOC_R));

  const deps = [fontsReady, data.title, data.fileName, data.size, data.mimeType, data.sha256];
  const docTexture = useCanvasTexture(DOC_TEX_W, DOC_TEX_H, ctx => drawDocument(ctx, data, fx.current.doc), deps);
  const frontTexture = useCanvasTexture(
    FRONT_TEX_W,
    FRONT_TEX_H,
    ctx => drawFront(ctx, data, fx.current.pulse, fx.current.readyAlpha),
    deps
  );

  useFrame((_, delta) => {
    const { data: d, focus: f, animate: anim, open: isOpen } = latest.current;
    const st = fx.current;
    const now = performance.now();
    const k = anim ? 6 : 1000;
    let dirtyDoc = false;
    let dirtyFront = false;

    // Green box on the document's title while the name is typed
    const titleGoal = f === 'title' ? 1 : 0;
    const a = anim ? THREE.MathUtils.damp(st.alpha, titleGoal, 10, delta) : titleGoal;
    if (Math.abs(a - st.alpha) > 0.002) dirtyDoc = true;
    st.alpha = Math.abs(a - titleGoal) < 0.004 ? titleGoal : a;
    st.doc.highlight = st.alpha > 0 ? { ...TITLE_RECT, alpha: st.alpha } : null;

    const pop = Math.min(1, (now - st.popAt) / POP_MS);
    if (pop < 1 || st.doc.pop !== 1) dirtyDoc = true;
    st.doc.pop = pop;

    const caret = f === 'title' && (!anim || Math.floor(now / BLINK_MS) % 2 === 0);
    if (caret !== st.doc.caret) dirtyDoc = true;
    st.doc.caret = caret;

    // Outline the flap while the drop zone is hovered or dragged over
    const readyGoal = f === 'file' ? 1 : 0;
    const r = anim ? THREE.MathUtils.damp(st.readyAlpha, readyGoal, 10, delta) : readyGoal;
    if (Math.abs(r - st.readyAlpha) > 0.002) dirtyFront = true;
    st.readyAlpha = Math.abs(r - readyGoal) < 0.004 ? readyGoal : r;

    // Lock flare after a file is picked
    const pt = (now - st.pulseAt) / PULSE_MS;
    const pulse = pt >= 0 && pt < 1 ? 1 - pt : 0;
    if (pulse > 0 || st.pulse > 0) dirtyFront = true;
    st.pulse = pulse;

    if (dirtyDoc) {
      const ctx = (docTexture.image as HTMLCanvasElement).getContext('2d');
      if (ctx) {
        drawDocument(ctx, d, st.doc);
        docTexture.needsUpdate = true;
      }
    }
    if (dirtyFront) {
      const ctx = (frontTexture.image as HTMLCanvasElement).getContext('2d');
      if (ctx) {
        drawFront(ctx, d, st.pulse, st.readyAlpha);
        frontTexture.needsUpdate = true;
      }
    }

    // Slide the document out when opened or while naming it; peek it out while a file is awaited
    const docY = isOpen || f === 'title' ? 1.15 : f === 'file' ? 0.45 : 0;
    const flap = isOpen || f === 'title' ? 0.32 : f === 'file' ? 0.5 : 0.1;
    if (doc.current) doc.current.position.y = THREE.MathUtils.damp(doc.current.position.y, docY, anim ? 6 : 1000, delta);
    if (front.current) front.current.rotation.x = THREE.MathUtils.damp(front.current.rotation.x, flap, anim ? 6 : 1000, delta);

    const l = lean.current;
    if (l) {
      l.rotation.x = THREE.MathUtils.damp(l.rotation.x, f === 'title' ? 0.1 : 0, k, delta);
      l.scale.setScalar(THREE.MathUtils.damp(l.scale.x, f ? 1.03 : 1, k, delta));
    }
  });

  const bottom = -FOLDER_H / 2;

  return (
    <group ref={group} {...handlers}>
      <group ref={lean}>
      <group position={[0, -0.45, 0]}>
        {/* Back of the folder */}
        <mesh geometry={backGeo} position={[0, 0, -0.12]}>
          <meshPhysicalMaterial color="#0b3650" metalness={0.3} roughness={0.45} clearcoat={0.8} clearcoatRoughness={0.3} />
        </mesh>

        {/* The document, between the back and the front */}
        <group ref={doc}>
          <mesh geometry={docGeo} position={[0, 0.02, -0.06]}>
            <meshStandardMaterial map={docTexture} roughness={0.8} side={THREE.DoubleSide} />
          </mesh>
        </group>

        {/* Front flap, hinged at the bottom edge */}
        <group ref={front} position={[0, bottom, 0]}>
          <group position={[0, FRONT_H / 2, 0]}>
            <mesh geometry={frontGeo}>
              <meshPhysicalMaterial color="#0e4a6b" metalness={0.35} roughness={0.35} clearcoat={1} clearcoatRoughness={0.2} />
            </mesh>
            <mesh geometry={frontFaceGeo} position={[0, 0, DEPTH / 2 + 0.012]}>
              <meshPhysicalMaterial
                map={frontTexture}
                emissive={SKY}
                emissiveIntensity={0.04}
                metalness={0.2}
                roughness={0.3}
                clearcoat={1}
                clearcoatRoughness={0.15}
              />
            </mesh>
          </group>
        </group>
      </group>
      </group>
    </group>
  );
};

export interface File3DProps {
  title: string;
  fileName: string;
  size: number;
  mimeType: string;
  /** Hex SHA-256 of the encrypted blob; empty before upload. */
  sha256?: string;
  height?: number;
  /** Form field in use, if any: the folder reacts live. */
  focus?: FileField | null;
}

const File3D: React.FC<File3DProps> = ({ height = 280, sha256 = '', focus = null, ...rest }) => {
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);

  return (
    <ModelStage height={height} cameraZ={6.3} hint="Drag to spin · click to open" label="3D preview of the encrypted file as a sealed folder.">
      <Folder data={{ ...rest, sha256 }} open={open} animate={!reduceMotion} onToggle={() => setOpen(o => !o)} focus={focus} />
      <GroundShadow y={-1.75} width={3.6} />
    </ModelStage>
  );
};

export default File3D;
