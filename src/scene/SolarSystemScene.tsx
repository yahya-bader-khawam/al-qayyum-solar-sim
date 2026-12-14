import { useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { EffectComposer, Bloom, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import type { CameraPreset, SimulationState } from '../physics/types';
import {
  CINEMATIC_START_ANGLE_RAD,
  ORBIT_OMEGA_VIS,
  ORBIT_VISUAL_RADIUS,
  V_SUN_VIS,
  createInitialVisualOrbitState,
  evalTiltedOrbitPosition,
  evalTiltedOrbitTangent,
  mapTangentDriftToVisual,
  type VisualOrbitState,
} from './proceduralFallback';
import { Starfield } from './Starfield';
import { SunMesh } from './SunMesh';
import { CausalWave } from './CausalWave';
import { EarthMesh } from './EarthMesh';
import { AlbedoRays } from './AlbedoRays';
import { CameraRig } from './CameraRig';
import { getSceneDelta } from './captureClock';

export interface SolarSystemSceneProps {
  stateRef: MutableRefObject<SimulationState>;
  cameraPreset: CameraPreset;
  activeBeat?: string;
  isPlaying?: boolean;
  onReady?: () => void;
}

interface VisualOrbitStepperProps {
  stateRef: MutableRefObject<SimulationState>;
  visualOrbitRef: MutableRefObject<VisualOrbitState>;
  cameraPreset: CameraPreset;
  isPlaying: boolean;
}

/**
 * Mounted FIRST inside <Canvas> so its useFrame runs before all meshes and CameraRig.
 * Drives Galilean-accurate moving Sun + 60.2°-tilted 3D helical Earth in Camera 1
 * and rock-steady planetary rest-frame lighting in Cameras 2, 3, and 4.
 */
function VisualOrbitStepper({
  stateRef,
  visualOrbitRef,
  cameraPreset,
  isPlaying,
}: VisualOrbitStepperProps) {
  useFrame((_, delta) => {
    const dt = getSceneDelta(delta);
    const sim = stateRef.current;
    const orbit = sim.orbit;
    const v = visualOrbitRef.current;

    const zeroSolar = sim.config.zeroSolarActive;
    const causalElapsed = sim.causalElapsedSeconds;

    // Detect fresh Test 1 / Beat 1 start or replay so the 3D helix and peel-off align cleanly
    const freshZeroSolarStart =
      zeroSolar &&
      causalElapsed < 2.0 &&
      (!v.wasZeroSolar || v.lastCausalElapsed > 10.0 || v.isUnbound);

    if (freshZeroSolarStart) {
      v.visualAngleRad = CINEMATIC_START_ANGLE_RAD;
      v.isUnbound = false;
      v.postImpactWallTime = 0;
      v.visualEjectionDist = 0;
      v.trailResetVersion += 1;
    }

    v.wasZeroSolar = zeroSolar;
    v.lastCausalElapsed = causalElapsed;

    // Advance galactic motion (+X) ONLY in Camera 1 while playing (starfield & trails stream -X)
    if (cameraPreset === 1 && isPlaying) {
      const dx = V_SUN_VIS * dt;
      v.galacticDelta = dx;
      v.galacticOffset += dx;
    } else {
      v.galacticDelta = 0;
    }

    const physicsUnbound = orbit.causalHorizonReached || !orbit.isBound;

    if (!physicsUnbound) {
      // Bound in 60.2°-tilted helical orbit around the moving Sun
      if (v.isUnbound) {
        // Restored from unbound state (e.g. Al-Qayyum / Baseline) -> re-seed clean helix
        v.isUnbound = false;
        v.postImpactWallTime = 0;
        v.visualEjectionDist = 0;
        v.trailResetVersion += 1;
      }

      if (cameraPreset === 1 && isPlaying) {
        v.visualAngleRad += dt * ORBIT_OMEGA_VIS;
      }

      const theta = v.visualAngleRad;
      evalTiltedOrbitPosition(theta, ORBIT_VISUAL_RADIUS, v.earthPos);
      v.releasePos.copy(v.earthPos);
      evalTiltedOrbitTangent(theta, v.releaseTangent);
    } else {
      // Exact causal horizon moment at 08:19 (t = 499.0 s): lock release position & unit tangent
      if (!v.isUnbound) {
        v.isUnbound = true;
        v.postImpactWallTime = 0;
        const theta = v.visualAngleRad;
        evalTiltedOrbitPosition(theta, ORBIT_VISUAL_RADIUS, v.releasePos);
        evalTiltedOrbitTangent(theta, v.releaseTangent);
      }

      if (cameraPreset === 1 && isPlaying) {
        v.postImpactWallTime += dt;
      }

      // Exact C1-continuous inertial escape velocity (matches R_orb * omega = 6.93 units/s at t=0,
      // tapering smoothly at 44 units so Earth peels dramatically into dark deep space without clipping)
      const vOrbMag = ORBIT_VISUAL_RADIUS * ORBIT_OMEGA_VIS;
      const wallDist = v.postImpactWallTime * vOrbMag;
      const physDist = mapTangentDriftToVisual(orbit.tangentDriftAU);
      const rawDist = Math.max(wallDist, physDist);
      v.visualEjectionDist = 44.0 * Math.tanh(rawDist / 44.0);

      v.earthPos
        .copy(v.releasePos)
        .addScaledVector(v.releaseTangent, v.visualEjectionDist);
    }

    // Illumination direction:
    //  - Camera 1: physically accurate vector from Earth's live 3D helical position to Sun [0,0,0]
    //  - Cameras 2/3/4: rock-steady equatorial solar angle (zero gimbal lock, consistent terminator)
    if (cameraPreset === 1) {
      v.sunDir.copy(v.earthPos).negate();
      if (v.sunDir.lengthSq() > 1e-6) {
        v.sunDir.normalize();
      } else {
        v.sunDir.set(-1, 0, 0);
      }
    } else {
      v.sunDir.set(-0.70, 0.04, -0.71).normalize();
    }
  });

  return null;
}

export function SolarSystemScene({
  stateRef,
  cameraPreset,
  activeBeat,
  isPlaying = true,
  onReady,
}: SolarSystemSceneProps) {
  const visualOrbitRef = useRef<VisualOrbitState>(createInitialVisualOrbitState());

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#050608]">
      <Canvas
        dpr={[1, 2]}
        camera={{
          fov: 42,
          near: 0.1,
          far: 1200,
          position: [16, 17, 47],
        }}
        gl={{
          antialias: true,
          preserveDrawingBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
          powerPreference: 'high-performance',
        }}
        onCreated={() => {
          onReady?.();
        }}
      >
        <color attach="background" args={['#050608']} />

        {/* Runs FIRST every frame to compute Galilean helical motion & deep-space escape */}
        <VisualOrbitStepper
          stateRef={stateRef}
          visualOrbitRef={visualOrbitRef}
          cameraPreset={cameraPreset}
          isPlaying={isPlaying}
        />

        {/* Deep obsidian cosmos + Milky Way + 3D parallax streaming starfield in Camera 1 */}
        <Starfield visualOrbitRef={visualOrbitRef} cameraPreset={cameraPreset} />

        {/* Commanding Sun (R=4.8) with 2.2s volumetric dissolve, HDR corona & golden galactic wake */}
        <SunMesh stateRef={stateRef} cameraPreset={cameraPreset} />

        {/* 60.2°-tilted orbital ring, glowing 3D helical-to-escape ribbon & causal shockwave */}
        <CausalWave
          stateRef={stateRef}
          visualOrbitRef={visualOrbitRef}
          cameraPreset={cameraPreset}
        />

        {/* Photorealistic 4K NASA Earth (R=0.90) + 3D clouds + Rayleigh atmosphere + Beat 3 beacons */}
        <EarthMesh
          stateRef={stateRef}
          visualOrbitRef={visualOrbitRef}
          cameraPreset={cameraPreset}
          activeBeat={activeBeat}
          isPlaying={isPlaying}
        />

        {/* Polar latitude rings & progressive bouncing solar albedo rays (Camera 3 only) */}
        <AlbedoRays
          stateRef={stateRef}
          visualOrbitRef={visualOrbitRef}
          cameraPreset={cameraPreset}
        />

        {/* Critically damped 4-preset camera rig + OrbitControls */}
        <CameraRig
          visualOrbitRef={visualOrbitRef}
          cameraPreset={cameraPreset}
          activeBeat={activeBeat}
        />

        {/* Clean, shimmer-free selective HDR Bloom */}
        <EffectComposer multisampling={0}>
          <Bloom
            mipmapBlur
            luminanceThreshold={1.15}
            luminanceSmoothing={0.35}
            intensity={0.62}
          />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      </Canvas>
    </div>
  );
}
