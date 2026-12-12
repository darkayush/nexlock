import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useReducedMotion } from 'framer-motion';
import { drawBack, drawFront, FACE_H, FACE_W, themeFor, type CardFaceData } from './cardFaces.js';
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
}

const CardModel: React.FC<CardModelProps> = ({ data, flipped, onFlip, animate }) => {
  const fontsReady = useFontsReady();
  const theme = themeFor(data.number);
  const group = useRef<THREE.Group>(null);
  const handlers = useTurntable(group, { baseY: flipped ? Math.PI : 0, animate, onClick: onFlip });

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
  const front = useCanvasTexture(FACE_W, FACE_H, ctx => drawFront(ctx, theme, data), deps);
  const back = useCanvasTexture(FACE_W, FACE_H, ctx => drawBack(ctx, theme, data), deps);

  const faceZ = DEPTH / 2 + BEVEL + 0.0008;

  return (
    <group ref={group} {...handlers}>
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
  );
};

export interface Card3DProps extends CardFaceData {
  /** Show the back (CVC side). The user can still flip it by clicking. */
  showBack?: boolean;
  height?: number;
}

const Card3D: React.FC<Card3DProps> = ({ showBack = false, height = 260, ...data }) => {
  const reduceMotion = useReducedMotion();
  const [flipped, setFlipped] = useState(showBack);
  useEffect(() => setFlipped(showBack), [showBack]);

  return (
    <ModelStage height={height} cameraZ={4.7} hint="Drag to spin · click to flip" label="3D preview of the saved card. Click to flip.">
      <CardModel data={data} flipped={flipped} onFlip={() => setFlipped(f => !f)} animate={!reduceMotion} />
      <GroundShadow y={-1.3} width={4.2} />
    </ModelStage>
  );
};

export default Card3D;
