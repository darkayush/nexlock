import React, { Component, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ModelInteractiveContext } from './hintContext.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/* ------------------------------------------------------------------------
   Pieces shared by the 3D item models (card, padlock, note).
   ------------------------------------------------------------------------ */

export const SANS = 'Inter, system-ui, sans-serif';
export const MONO = '"JetBrains Mono", ui-monospace, monospace';

export const roundedShape = (w: number, h: number, r: number) => {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
};

/** A flat rounded face with UVs stretched 0..1 across it, ready for a canvas texture. */
export const roundedFaceGeometry = (w: number, h: number, r: number) => {
  const geo = new THREE.ShapeGeometry(roundedShape(w, h, r), 24);
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) + w / 2) / w;
    uv[i * 2 + 1] = (pos.getY(i) + h / 2) / h;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
};

/** Path for a rounded rectangle on a 2D canvas. */
export const roundedPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/** Shrinks the font until the text fits the given width. */
export const fitText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: string,
  size: number,
  family: string,
  maxW: number
) => {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (s > 14 && ctx.measureText(text).width > maxW) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${family}`;
  }
};

/** Cuts text to fit a width, adding an ellipsis. */
export const ellipsize = (ctx: CanvasRenderingContext2D, text: string, maxW: number) => {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
};

/* ---------------- live typing (used by the add/edit form) ---------------- */

/** A glowing box around the field being typed, in canvas pixels. */
export interface TypingHighlight {
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: number;
}

export const HIGHLIGHT = '#00E65B';

export const drawHighlight = (ctx: CanvasRenderingContext2D, h?: TypingHighlight | null) => {
  if (!h || h.alpha < 0.01) return;
  ctx.save();
  ctx.globalAlpha = h.alpha;
  roundedPath(ctx, h.x, h.y, h.w, h.h, 18);
  ctx.fillStyle = 'rgba(0,230,91,0.08)';
  ctx.fill();
  ctx.shadowColor = 'rgba(0,230,91,0.9)';
  ctx.shadowBlur = 22;
  ctx.strokeStyle = HIGHLIGHT;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();
};

/**
 * Draws text left-aligned at (x, y). While `pop` < 1 the last character rises
 * and fades in. Returns where the text ends, for the caret.
 */
export const typedText = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, pop = 1) => {
  const trimmed = text.replace(/\s+$/, '');
  if (pop >= 1 || !trimmed) {
    ctx.fillText(text, x, y);
    return x + ctx.measureText(trimmed).width;
  }
  const head = trimmed.slice(0, -1);
  ctx.fillText(head, x, y);
  const lx = x + ctx.measureText(head).width;
  const e = 1 - Math.pow(1 - pop, 3);
  ctx.save();
  ctx.globalAlpha *= e;
  ctx.fillText(trimmed.slice(-1), lx, y + (1 - e) * 20);
  ctx.restore();
  return x + ctx.measureText(trimmed).width;
};

export const caretAt = (ctx: CanvasRenderingContext2D, x: number, baseline: number, size: number) => {
  ctx.save();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = HIGHLIGHT;
  ctx.fillRect(x + 6, baseline - size * 0.82, Math.max(3, size * 0.07), size * 0.95);
  ctx.restore();
};

export const fontSize = (ctx: CanvasRenderingContext2D) => Number(/(\d+)px/.exec(ctx.font)?.[1] || 32);

export const useFontsReady = () => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([
      document.fonts.load('400 30px Inter'),
      document.fonts.load('600 36px Inter'),
      document.fonts.load('700 64px Inter'),
      document.fonts.load('500 64px "JetBrains Mono"'),
    ])
      .catch(() => undefined)
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);
  return ready;
};

/**
 * A canvas texture redrawn whenever `deps` change. It is wiped and freed when the
 * model goes away, so decrypted details don't linger in memory or on the GPU.
 */
export const useCanvasTexture = (
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  deps: unknown[]
) => {
  const { gl } = useThree();
  const [canvas] = useState(() => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  });
  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = gl.capabilities.getMaxAnisotropy();
    return t;
  }, [canvas, gl]);

  useEffect(() => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    draw(ctx);
    texture.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(
    () => () => {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      texture.dispose();
      canvas.width = 0;
    },
    [canvas, texture]
  );
  return texture;
};

/** Frees geometries when the model unmounts. */
export const useDisposable = <T extends { dispose: () => void }>(make: () => T): T => {
  const value = useMemo(make, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => value.dispose(), [value]);
  return value;
};

/** Neutral studio reflections, generated locally (no HDR download). */
const StudioEnvironment: React.FC = () => {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    // Keep reflections subtle so dark materials stay dark
    scene.environmentIntensity = 0.35;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
};

/** Soft round shadow under a model. */
export const GroundShadow: React.FC<{ y: number; width: number; depth?: number }> = ({ y, width, depth = 1.3 }) => {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh position={[0, y, -0.4]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[width, depth]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} />
    </mesh>
  );
};

interface TurntableOptions {
  /** Resting rotation around the vertical axis (e.g. Math.PI to show a card's back). */
  baseY: number;
  animate: boolean;
  /** Called on a click (a press without dragging) or a drag past 90°. */
  onClick: () => void;
  tilt?: number;
}

/**
 * Drag to spin, click to act, tilt toward the pointer and float gently.
 * Returns pointer handlers for the model's root group.
 */
export const useTurntable = (group: RefObject<THREE.Group>, options: TurntableOptions) => {
  const opts = useRef(options);
  opts.current = options;
  const drag = useRef({ active: false, lastX: 0, moved: 0, spin: 0 });

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const { baseY, animate, tilt = 1 } = opts.current;
    const d = drag.current;
    if (!d.active) d.spin = THREE.MathUtils.damp(d.spin, 0, 6, delta);
    const t = state.clock.elapsedTime;
    const targetY = baseY + d.spin + (animate ? state.pointer.x * 0.28 * tilt : 0);
    const targetX = animate ? -state.pointer.y * 0.18 * tilt : 0;
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, targetY, 7, delta);
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, targetX, 7, delta);
    g.rotation.z = animate ? Math.sin(t * 0.6) * 0.015 : 0;
    g.position.y = animate ? Math.sin(t * 0.9) * 0.05 : 0;
  });

  const end = () => {
    const d = drag.current;
    if (!d.active) return;
    d.active = false;
    if (d.moved < 5 || Math.abs(d.spin) > Math.PI / 2) {
      d.spin = 0;
      opts.current.onClick();
    }
  };

  return {
    onPointerDown: (e: { clientX: number; target: EventTarget | null; pointerId: number; stopPropagation: () => void }) => {
      e.stopPropagation();
      (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
      drag.current = { ...drag.current, active: true, lastX: e.clientX, moved: 0 };
    },
    onPointerMove: (e: { clientX: number }) => {
      const d = drag.current;
      if (!d.active) return;
      const dx = e.clientX - d.lastX;
      d.lastX = e.clientX;
      d.moved += Math.abs(dx);
      d.spin += dx * 0.012;
    },
    onPointerUp: end,
    onPointerLeave: end,
    onPointerOver: () => (document.body.style.cursor = 'grab'),
    onPointerOut: () => (document.body.style.cursor = ''),
  };
};

const hasWebGL = () => {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
};

// If WebGL fails for any reason, quietly render nothing instead of breaking the page
class WebGLBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('3D model failed to render; showing the normal fields only.', error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Pulls the camera back when the canvas is too narrow, so a model spinning
 * within `radius` of the centre never leaves the frame.
 */
const FitCamera: React.FC<{ baseZ: number; radius: number }> = ({ baseZ, radius }) => {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (!size.width || !size.height) return;
    // Half-width of the view at distance 1; a circle of `radius` in the spin plane
    // stays inside it when the camera is at least this far away
    const t = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * (size.width / size.height);
    cam.position.z = Math.max(baseZ, radius * Math.sqrt(1 + 1 / (t * t)));
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height, baseZ, radius]);
  return null;
};

interface ModelStageProps {
  height: number;
  cameraZ: number;
  label: string;
  /** Model's reach from the centre while it spins; the camera backs off to keep it in view. */
  fitRadius?: number;
  /** Colour of the under-glow and side light (defaults to the brand green). */
  accent?: string;
  children: ReactNode;
}

/** The canvas, lights and framing shared by every item model. */
export const ModelStage: React.FC<ModelStageProps> = ({ height, cameraZ, label, fitRadius, accent, children }) => {
  const [webgl] = useState(hasWebGL);
  const interactive = useContext(ModelInteractiveContext);
  useEffect(() => () => void (document.body.style.cursor = ''), []);
  if (!webgl) return null;

  return (
    <WebGLBoundary>
      <div className="relative w-full select-none" style={{ height }}>
        {/* Green under-glow, matching the rest of the UI */}
        <div
          className={`pointer-events-none absolute inset-x-[20%] bottom-4 h-16 rounded-[50%] blur-2xl ${accent ? '' : 'bg-brand-400/15'}`}
          style={accent ? { backgroundColor: accent, opacity: 0.15 } : undefined}
        />
        <Canvas
          dpr={[1, 2]}
          camera={{ position: [0, 0, cameraZ], fov: 38 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
          aria-label={label}
          role="img"
          // R3F turns pointer events back on for its canvas; switch them off for decoration
          style={interactive ? undefined : { pointerEvents: 'none' }}
        >
          {fitRadius && <FitCamera baseZ={cameraZ} radius={fitRadius} />}
          <StudioEnvironment />
          <ambientLight intensity={0.35} />
          <directionalLight position={[3, 4, 5]} intensity={1.1} />
          <pointLight position={[-3, -1, 2]} intensity={6} distance={9} color={accent ?? '#00E65B'} />
          {children}
        </Canvas>
      </div>
    </WebGLBoundary>
  );
};
