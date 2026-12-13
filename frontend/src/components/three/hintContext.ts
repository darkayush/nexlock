import { createContext } from 'react';

/**
 * Set to false to show a 3D model as decoration only: no "drag to spin" hint and
 * no pointer handling, so clicks reach the surrounding button. Kept apart from
 * shared.tsx so that importing it doesn't pull three.js into the main bundle.
 */
export const ModelInteractiveContext = createContext(true);
