import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import type { OrbitState } from '../physics/types';

/** Commanding ~5.33 : 1 Sun-to-Earth proportion for dramatic Camera 1 scale */
export const SUN_RADIUS = 4.8;
export const EARTH_RADIUS = 0.9;
export const ORBIT_VISUAL_RADIUS = 16.5;

/** Visual galactic travel speed of the Sun along +X in Camera 1 (world units/sec) */
export const V_SUN_VIS = 2.6;

/** Smooth visual orbital angular speed of Earth in Camera 1 (rad/sec) */
export const ORBIT_OMEGA_VIS = 0.42;

/**
 * Exact real-world solar system geometry: Earth's orbital plane is tilted 60.2 deg
 * to the Sun's galactic velocity (+X), creating a physically accurate 3D helical
 * corkscrew through the Milky Way.
 *
 * Orthonormal basis for the 60.2°-tilted orbital plane:
 *  - ORBIT_U = (-sin 29.8°, 0, cos 29.8°)
 *  - ORBIT_V = (0, 1, 0)
 *  - ORBIT_NORMAL = (cos 29.8°, 0, sin 29.8°), so dot(+X, ORBIT_NORMAL) = sin(60.2°)
 */
const TILT_FROM_YZ_RAD = (29.8 * Math.PI) / 180;
export const ORBIT_U = new THREE.Vector3(
  -Math.sin(TILT_FROM_YZ_RAD),
  0,
  Math.cos(TILT_FROM_YZ_RAD),
).normalize();
export const ORBIT_V = new THREE.Vector3(0, 1, 0);
export const ORBIT_NORMAL = new THREE.Vector3(
  Math.cos(TILT_FROM_YZ_RAD),
  0,
  Math.sin(TILT_FROM_YZ_RAD),
).normalize();

/**
 * Starting angle calibrated so after ~11.9s of Beat 1 (00:00 -> 08:19 at 0.42 rad/s,
 * sweeping +5.00 rad), Earth reaches the front-upper arc (~+0.36 rad) and peels cleanly
 * UP and OUT into open dark deep space across the 16:9 frame.
 */
export const CINEMATIC_START_ANGLE_RAD = -4.64;

/** Evaluates Earth's position on the 60.2°-tilted orbital circle relative to the Sun. */
export function evalTiltedOrbitPosition(
  angleRad: number,
  radius = ORBIT_VISUAL_RADIUS,
  target = new THREE.Vector3(),
): THREE.Vector3 {
  const c = Math.cos(angleRad) * radius;
  const s = Math.sin(angleRad) * radius;
  return target
    .set(0, 0, 0)
    .addScaledVector(ORBIT_U, c)
    .addScaledVector(ORBIT_V, s);
}

/** Evaluates Earth's unit orbital tangent on the 60.2°-tilted orbital circle. */
export function evalTiltedOrbitTangent(
  angleRad: number,
  target = new THREE.Vector3(),
): THREE.Vector3 {
  const ds = -Math.sin(angleRad);
  const dc = Math.cos(angleRad);
  return target
    .set(0, 0, 0)
    .addScaledVector(ORBIT_U, ds)
    .addScaledVector(ORBIT_V, dc)
    .normalize();
}

/**
 * Shared decoupled visual orbital state updated once per frame before scene meshes render.
 * Uses Galilean relativity: the moving Sun sits at [0,0,0] while the 3D starfield and
 * glowing helical/solar trails stream backward along -X at V_SUN_VIS, eliminating any
 * WebGL float32 precision loss over long sessions while delivering exact 3D helical motion.
 */
export interface VisualOrbitState {
  /** Decoupled visual orbital angle in radians on the 60.2°-tilted plane */
  visualAngleRad: number;
  /** Accumulated galactic distance traveled along +X (drives 3D starfield parallax) */
  galacticOffset: number;
  /** Delta galactic travel along +X during the current frame (advects 3D wake/helix trails) */
  galacticDelta: number;
  /** Exact 3D rendered position of Earth relative to Sun origin [0, 0, 0] */
  earthPos: THREE.Vector3;
  /** Exact 3D release point on the 60.2°-tilted R=16.5 orbit when causal horizon hit Earth */
  releasePos: THREE.Vector3;
  /** Exact 3D unit orbital tangent vector at release */
  releaseTangent: THREE.Vector3;
  /** Smooth world-unit tangential displacement along releaseTangent since 08:19 */
  visualEjectionDist: number;
  /** Wall-clock seconds elapsed since causal horizon reached Earth */
  postImpactWallTime: number;
  /** True once Earth has snapped off its helical orbit */
  isUnbound: boolean;
  /** Normalized direction from Earth toward the Sun at [0, 0, 0] */
  sunDir: THREE.Vector3;
  /** Tracks previous causalElapsedSeconds to detect clean Beat 1 replays */
  lastCausalElapsed: number;
  /** Tracks previous zeroSolarActive flag to align Beat 1 starting angle */
  wasZeroSolar: boolean;
  /** Monotonic counter incremented on Beat 1 reset so 3D trails cleanly re-seed */
  trailResetVersion: number;
}

export function createInitialVisualOrbitState(): VisualOrbitState {
  const angle = CINEMATIC_START_ANGLE_RAD;
  const earthPos = evalTiltedOrbitPosition(angle, ORBIT_VISUAL_RADIUS, new THREE.Vector3());
  const releasePos = earthPos.clone();
  const releaseTangent = evalTiltedOrbitTangent(angle, new THREE.Vector3());
  const sunDir = earthPos.clone().negate().normalize();

  return {
    visualAngleRad: angle,
    galacticOffset: 0,
    galacticDelta: 0,
    earthPos,
    releasePos,
    releaseTangent,
    visualEjectionDist: 0,
    postImpactWallTime: 0,
    isUnbound: false,
    sunDir,
    lastCausalElapsed: 0,
    wasZeroSolar: false,
    trailResetVersion: 0,
  };
}

/**
 * Maps physical tangential drift distance (in AU) to a smooth, monotonic visual
 * displacement in scene units (asymptotically bounded at 44 units so Earth stays
 * cleanly framed in Camera 1 and avoids WebGL float32 jitter over millennia).
 */
export function mapTangentDriftToVisual(tangentDriftAU: number): number {
  if (tangentDriftAU <= 0) return 0;
  return 44.0 * Math.tanh((tangentDriftAU * 200.0 + tangentDriftAU * 20.0) / 44.0);
}

/** Computes Earth's release point on the tilted orbital circle from OrbitState (stateless). */
export function computeReleaseWorldPosition(
  orbit: OrbitState,
  target = new THREE.Vector3(),
): THREE.Vector3 {
  const theta = orbit.releaseAngleRad ?? orbit.angleRad;
  return evalTiltedOrbitPosition(theta, ORBIT_VISUAL_RADIUS, target);
}

/** Computes Earth's 3D unit tangent vector on the tilted orbital circle (stateless). */
export function computeReleaseTangent3D(
  orbit: OrbitState,
  target = new THREE.Vector3(),
): THREE.Vector3 {
  const theta = orbit.releaseAngleRad ?? orbit.angleRad;
  return evalTiltedOrbitTangent(theta, target);
}

/** Computes Earth's 3D position directly from OrbitState (stateless helper). */
export function computeEarthWorldPosition(
  orbit: OrbitState,
  target = new THREE.Vector3(),
): THREE.Vector3 {
  if (orbit.isBound && !orbit.causalHorizonReached) {
    return evalTiltedOrbitPosition(orbit.angleRad, ORBIT_VISUAL_RADIUS, target);
  }
  const releasePos = computeReleaseWorldPosition(orbit, target);
  const tangent = computeReleaseTangent3D(orbit, new THREE.Vector3());
  const visualDrift = mapTangentDriftToVisual(orbit.tangentDriftAU);
  return releasePos.addScaledVector(tangent, visualDrift);
}

export interface EarthTextureBundle {
  dayMap: THREE.Texture;
  nightMap: THREE.Texture;
  normalMap: THREE.Texture;
  bumpMap: THREE.Texture;
  specularMap: THREE.Texture;
  cloudsMap: THREE.Texture;
  isFallback: boolean;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(tex: THREE.Texture, isColor: boolean): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Emergency procedural Canvas2D fallback textures used only before local NASA
 * equirectangular maps finish loading or if a local file is unavailable.
 */
export function createFallbackEarthTextures(): EarthTextureBundle {
  const w = 512;
  const h = 256;

  const [dayCanvas, dayCtx] = makeCanvas(w, h);
  const oceanGrad = dayCtx.createLinearGradient(0, 0, 0, h);
  oceanGrad.addColorStop(0, '#D8E3EC');
  oceanGrad.addColorStop(0.12, '#163560');
  oceanGrad.addColorStop(0.5, '#0F2B56');
  oceanGrad.addColorStop(0.88, '#163560');
  oceanGrad.addColorStop(1, '#DCE6EF');
  dayCtx.fillStyle = oceanGrad;
  dayCtx.fillRect(0, 0, w, h);

  dayCtx.fillStyle = '#3B5C3A';
  const blobs: [number, number, number, number][] = [
    [130, 88, 52, 34],
    [162, 168, 28, 44],
    [272, 82, 46, 26],
    [280, 142, 34, 42],
    [356, 86, 62, 36],
    [432, 174, 28, 20],
  ];
  for (const [cx, cy, rx, ry] of blobs) {
    dayCtx.beginPath();
    dayCtx.ellipse(cx, cy, rx, ry, 0.15, 0, Math.PI * 2);
    dayCtx.fill();
  }

  const [nightCanvas, nightCtx] = makeCanvas(w, h);
  nightCtx.fillStyle = '#020305';
  nightCtx.fillRect(0, 0, w, h);
  nightCtx.fillStyle = '#F2B857';
  for (const [cx, cy, rx, ry] of blobs) {
    for (let i = 0; i < 24; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = Math.sqrt((i + 0.5) / 24) * 0.72;
      const x = cx + Math.cos(a) * rx * r;
      const y = cy + Math.sin(a) * ry * r;
      nightCtx.fillRect(x, y, 2, 2);
    }
  }

  const [normCanvas, normCtx] = makeCanvas(w, h);
  normCtx.fillStyle = 'rgb(128, 128, 255)';
  normCtx.fillRect(0, 0, w, h);

  const [bumpCanvas, bumpCtx] = makeCanvas(w, h);
  bumpCtx.fillStyle = '#000000';
  bumpCtx.fillRect(0, 0, w, h);
  bumpCtx.fillStyle = '#555555';
  for (const [cx, cy, rx, ry] of blobs) {
    bumpCtx.beginPath();
    bumpCtx.ellipse(cx, cy, rx * 0.7, ry * 0.7, 0.15, 0, Math.PI * 2);
    bumpCtx.fill();
  }

  const [specCanvas, specCtx] = makeCanvas(w, h);
  specCtx.fillStyle = '#FFFFFF';
  specCtx.fillRect(0, 0, w, h);
  specCtx.fillStyle = '#000000';
  for (const [cx, cy, rx, ry] of blobs) {
    specCtx.beginPath();
    specCtx.ellipse(cx, cy, rx, ry, 0.15, 0, Math.PI * 2);
    specCtx.fill();
  }

  const [cloudCanvas, cloudCtx] = makeCanvas(w, h);
  cloudCtx.fillStyle = '#000000';
  cloudCtx.fillRect(0, 0, w, h);
  cloudCtx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  for (let i = 0; i < 42; i++) {
    const cx = (i * 97) % w;
    const cy = 24 + ((i * 53) % (h - 48));
    cloudCtx.beginPath();
    cloudCtx.ellipse(cx, cy, 34, 9, (i % 5) * 0.15, 0, Math.PI * 2);
    cloudCtx.fill();
  }

  return {
    dayMap: configureTexture(new THREE.CanvasTexture(dayCanvas), true),
    nightMap: configureTexture(new THREE.CanvasTexture(nightCanvas), true),
    normalMap: configureTexture(new THREE.CanvasTexture(normCanvas), false),
    bumpMap: configureTexture(new THREE.CanvasTexture(bumpCanvas), false),
    specularMap: configureTexture(new THREE.CanvasTexture(specCanvas), false),
    cloudsMap: configureTexture(new THREE.CanvasTexture(cloudCanvas), false),
    isFallback: true,
  };
}

/**
 * Loads local NASA equirectangular textures from /textures/* (100% offline,
 * zero external CDN URLs) with seamless Canvas2D fallback on initial mount.
 */
export function useEarthTextures(): EarthTextureBundle {
  const fallback = useMemo(() => createFallbackEarthTextures(), []);
  const [bundle, setBundle] = useState<EarthTextureBundle>(fallback);

  useEffect(() => {
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    const loadedTextures: THREE.Texture[] = [];

    const loadOne = (url: string, isColor: boolean, fb: THREE.Texture): Promise<THREE.Texture> =>
      new Promise((resolve) => {
        loader.load(
          url,
          (tex) => {
            if (cancelled) {
              tex.dispose();
              resolve(fb);
              return;
            }
            configureTexture(tex, isColor);
            loadedTextures.push(tex);
            resolve(tex);
          },
          undefined,
          () => {
            resolve(fb);
          },
        );
      });

    Promise.all([
      loadOne('/textures/earth_day.jpg', true, fallback.dayMap),
      loadOne('/textures/earth_night.jpg', true, fallback.nightMap),
      loadOne('/textures/earth_normal.jpg', false, fallback.normalMap),
      loadOne('/textures/earth_bump.jpg', false, fallback.bumpMap),
      loadOne('/textures/earth_specular.jpg', false, fallback.specularMap),
      loadOne('/textures/earth_clouds.jpg', false, fallback.cloudsMap),
    ]).then(([dayMap, nightMap, normalMap, bumpMap, specularMap, cloudsMap]) => {
      if (cancelled) return;
      const allFallback =
        dayMap === fallback.dayMap &&
        nightMap === fallback.nightMap &&
        cloudsMap === fallback.cloudsMap;
      setBundle({
        dayMap,
        nightMap,
        normalMap,
        bumpMap,
        specularMap,
        cloudsMap,
        isFallback: allFallback,
      });
    });

    return () => {
      cancelled = true;
      for (const tex of loadedTextures) {
        tex.dispose();
      }
    };
  }, [fallback]);

  useEffect(() => {
    return () => {
      fallback.dayMap.dispose();
      fallback.nightMap.dispose();
      fallback.normalMap.dispose();
      fallback.bumpMap.dispose();
      fallback.specularMap.dispose();
      fallback.cloudsMap.dispose();
    };
  }, [fallback]);

  return bundle;
}
