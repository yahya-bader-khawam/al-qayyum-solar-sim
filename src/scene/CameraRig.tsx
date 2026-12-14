import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type { CameraPreset } from '../physics/types';
import type { VisualOrbitState } from './proceduralFallback';
import { getSceneDelta } from './captureClock';

export interface CameraRigProps {
  visualOrbitRef: MutableRefObject<VisualOrbitState>;
  cameraPreset: CameraPreset;
  activeBeat?: string;
}

/**
 * Smooth critically damped camera transitions + OrbitControls across all 4 presets:
 *  - 1 (Orbital Wide): Epic 3/4 diagonal co-moving view framing the massive Sun (R=4.8),
 *      its golden galactic flight wake, Earth's 60.2° helical corkscrew, the expanding
 *      causal wavefront, and Earth's dead-straight inertial peel-off into deep space.
 *  - 2 (Earth Hero Close-Up): Lush 3/4 terminator hero framing scaled to EARTH_RADIUS=0.90.
 *  - 3 (Precision Dial View): Centered Earth + polar latitude rings + bouncing AlbedoRays.
 *  - 4 (Al-Qayyum Mode): Luminous sunlit Earth framed cleanly in the upper ~62% of the 16:9
 *      stage, leaving generous dark space below for the large mobile-readable Arabic 28:71 card.
 */
export function CameraRig({ visualOrbitRef, cameraPreset, activeBeat }: CameraRigProps) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const prevEarthPosRef = useRef<THREE.Vector3 | null>(null);
  const isTransitioningRef = useRef<boolean>(true);
  const transitionElapsedRef = useRef<number>(0);
  const prevPresetRef = useRef<CameraPreset | null>(null);
  const prevBeatRef = useRef<string | undefined>(undefined);
  const userDraggingRef = useRef<boolean>(false);
  const userHasOrbitedPreset1Ref = useRef<boolean>(false);

  const tmpEarthDelta = useMemo(() => new THREE.Vector3(), []);
  const tmpTangent = useMemo(() => new THREE.Vector3(), []);
  const tmpDesiredPos = useMemo(() => new THREE.Vector3(), []);
  const tmpDesiredTarget = useMemo(() => new THREE.Vector3(), []);
  const tmpOffsetDir = useMemo(() => new THREE.Vector3(), []);
  const worldUp = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useEffect(() => {
    if (prevPresetRef.current !== cameraPreset || prevBeatRef.current !== activeBeat) {
      prevPresetRef.current = cameraPreset;
      prevBeatRef.current = activeBeat;
      isTransitioningRef.current = true;
      transitionElapsedRef.current = 0;
      userHasOrbitedPreset1Ref.current = false;
    }
  }, [cameraPreset, activeBeat]);

  useFrame((_, delta) => {
    const dt = getSceneDelta(delta);
    const controls = controlsRef.current;
    const vOrbit = visualOrbitRef.current;
    const earthPos = vOrbit.earthPos;
    const sunDir = vOrbit.sunDir;

    if (!prevEarthPosRef.current) {
      prevEarthPosRef.current = earthPos.clone();
    }
    tmpEarthDelta.subVectors(earthPos, prevEarthPosRef.current);
    prevEarthPosRef.current.copy(earthPos);

    tmpTangent.crossVectors(worldUp, sunDir);
    if (tmpTangent.lengthSq() < 1e-6) {
      tmpTangent.set(0, 0, 1);
    } else {
      tmpTangent.normalize();
    }

    // Compute desired camera position & look-at target for the active preset
    if (cameraPreset === 1) {
      if (vOrbit.isUnbound) {
        // Smoothly pull back & pan so BOTH the ghost Sun's helical wake AND Earth
        // peeling straight off into dark deep space stay dramatically framed in 16:9
        const ejection = vOrbit.visualEjectionDist;
        tmpDesiredTarget.set(
          -6.5 + earthPos.x * 0.34,
          earthPos.y * 0.38,
          earthPos.z * 0.25,
        );
        tmpDesiredPos.set(
          16.5 + ejection * 0.25,
          17.5 + ejection * 0.38,
          47.5 + ejection * 0.62,
        );
      } else {
        // 3/4 diagonal framing: massive Sun on right-of-center, golden galactic wake
        // & Earth's glowing 60.2° 3D helix unspooling cleanly across the left two-thirds
        tmpDesiredTarget.set(-7.0, 0.0, 0.0);
        tmpDesiredPos.set(16.0, 17.0, 47.0);
      }
    } else if (cameraPreset === 2) {
      // Earth Hero Close-Up (scaled for EARTH_RADIUS = 0.90)
      tmpDesiredTarget.copy(earthPos);
      tmpOffsetDir
        .set(0, 0, 0)
        .addScaledVector(sunDir, 0.38)
        .addScaledVector(tmpTangent, 0.88)
        .addScaledVector(worldUp, 0.22)
        .normalize();
      tmpDesiredPos.copy(earthPos).addScaledVector(tmpOffsetDir, 2.80);
    } else if (cameraPreset === 3) {
      // Precision Dial View (scaled for EARTH_RADIUS = 0.90)
      // Positioned on the opposite side (-tmpTangent) so sunlit Earth & bouncing albedo rays
      // enter and reflect cleanly on the RIGHT side of the 16:9 frame, clear of the Top-Left widget.
      tmpDesiredTarget.copy(earthPos);
      tmpOffsetDir
        .set(0, 0, 0)
        .addScaledVector(sunDir, 0.26)
        .addScaledVector(tmpTangent, -0.93)
        .addScaledVector(worldUp, 0.24)
        .normalize();
      tmpDesiredPos.copy(earthPos).addScaledVector(tmpOffsetDir, 3.20);
    } else {
      // Preset 4 — Al-Qayyum Mode:
      // Frame restored sunlit Earth slightly higher in the upper ~62% of the 16:9 stage
      // so the large mobile-readable Arabic Surah Al-Qasas (28:71) glass card sits cleanly beneath
      tmpDesiredTarget.copy(earthPos).addScaledVector(worldUp, -0.44);
      tmpOffsetDir
        .set(0, 0, 0)
        .addScaledVector(sunDir, 0.72)
        .addScaledVector(tmpTangent, 0.64)
        .addScaledVector(worldUp, 0.14)
        .normalize();
      tmpDesiredPos.copy(earthPos).addScaledVector(tmpOffsetDir, 4.35);
    }

    // Apply optional smooth investigative documentary camera choreography during ?capture=1
    const camOffset = typeof window !== 'undefined' ? window.__SIM_CAM_OFFSET__ : null;
    if (camOffset) {
      if (typeof camOffset.targetX === 'number') {
        tmpDesiredTarget.x = camOffset.targetX;
      }
      const rel = tmpDesiredPos.clone().sub(tmpDesiredTarget);
      if (camOffset.yawRad) {
        rel.applyAxisAngle(worldUp, camOffset.yawRad);
      }
      if (camOffset.pitchRad) {
        const rightAxis = new THREE.Vector3().crossVectors(rel, worldUp).normalize();
        if (rightAxis.lengthSq() > 1e-6) {
          rel.applyAxisAngle(rightAxis, camOffset.pitchRad);
        }
      }
      if (camOffset.zoomFactor && camOffset.zoomFactor > 0.2) {
        rel.multiplyScalar(1 / camOffset.zoomFactor);
      }
      tmpDesiredPos.copy(tmpDesiredTarget).add(rel);
      if (camOffset.snap) {
        camera.position.copy(tmpDesiredPos);
        if (controls) {
          controls.target.copy(tmpDesiredTarget);
          controls.update();
        } else {
          camera.lookAt(tmpDesiredTarget);
        }
        isTransitioningRef.current = false;
        return;
      }
    }

    // In Earth-tracking presets (2, 3, 4), carry camera & target with any Earth translation
    if (cameraPreset !== 1 && tmpEarthDelta.lengthSq() > 0) {
      camera.position.add(tmpEarthDelta);
      if (controls) {
        controls.target.add(tmpEarthDelta);
      }
    }

    // In Camera 1 during post-08:19 deep-space escape, continuously glide camera back
    const followEjectionInCam1 =
      cameraPreset === 1 && vOrbit.isUnbound && !userHasOrbitedPreset1Ref.current;

    if ((isTransitioningRef.current || followEjectionInCam1 || Boolean(camOffset)) && !userDraggingRef.current) {
      transitionElapsedRef.current += dt;
      const lambda = camOffset ? 14.0 : followEjectionInCam1 && !isTransitioningRef.current ? 2.2 : 5.2;
      const alpha = camOffset ? 1.0 : 1 - Math.exp(-lambda * dt);

      camera.position.lerp(tmpDesiredPos, alpha);
      if (controls) {
        controls.target.lerp(tmpDesiredTarget, alpha);
      } else {
        camera.lookAt(tmpDesiredTarget);
      }

      if (isTransitioningRef.current) {
        const posDist = camera.position.distanceTo(tmpDesiredPos);
        const tgtDist = controls ? controls.target.distanceTo(tmpDesiredTarget) : 0;
        if ((posDist < 0.03 && tgtDist < 0.025) || transitionElapsedRef.current > 2.4) {
          isTransitioningRef.current = false;
        }
      }
    }

    if (controls) {
      controls.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      enablePan={cameraPreset === 1}
      rotateSpeed={0.65}
      zoomSpeed={0.85}
      minDistance={cameraPreset === 1 ? 16 : 1.55}
      maxDistance={cameraPreset === 1 ? 160 : 12}
      onStart={() => {
        userDraggingRef.current = true;
        isTransitioningRef.current = false;
        if (cameraPreset === 1) {
          userHasOrbitedPreset1Ref.current = true;
        }
      }}
      onEnd={() => {
        userDraggingRef.current = false;
      }}
    />
  );
}
