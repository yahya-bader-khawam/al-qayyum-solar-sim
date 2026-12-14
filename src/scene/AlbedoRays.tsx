import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CameraPreset, SimulationState } from '../physics/types';
import { EARTH_RADIUS, type VisualOrbitState } from './proceduralFallback';

export interface AlbedoRaysProps {
  stateRef: MutableRefObject<SimulationState>;
  visualOrbitRef: MutableRefObject<VisualOrbitState>;
  cameraPreset: CameraPreset;
}

interface RayDescriptor {
  latSign: 1 | -1;
  /** Fixed polar-to-midlat strike latitude sin(lat) so rays visually trace the advancing ice edge */
  sinLat: number;
  /** Ice coverage threshold where this latitude band turns into a reflective white ice mirror */
  iceThreshold: number;
  azimuthOffset: number;
  phase: number;
}

const RAY_DESCRIPTORS: RayDescriptor[] = [
  { latSign: 1, sinLat: 0.86, iceThreshold: 0.04, azimuthOffset: -0.20, phase: 0.0 },
  { latSign: 1, sinLat: 0.62, iceThreshold: 0.24, azimuthOffset: 0.06, phase: 0.28 },
  { latSign: 1, sinLat: 0.34, iceThreshold: 0.52, azimuthOffset: 0.26, phase: 0.56 },
  { latSign: -1, sinLat: 0.86, iceThreshold: 0.04, azimuthOffset: -0.16, phase: 0.14 },
  { latSign: -1, sinLat: 0.62, iceThreshold: 0.24, azimuthOffset: 0.08, phase: 0.44 },
  { latSign: -1, sinLat: 0.34, iceThreshold: 0.52, azimuthOffset: 0.28, phase: 0.72 },
];

/**
 * Visible ONLY in Camera 3 (Precision Dial View).
 * - Incoming golden solar rays visibly dim slightly as solarOutput drops from 100% -> 92%.
 * - At 0% ice, incoming rays are ABSORBED (zero reflected bounce rays).
 * - As polar ice creeps from poles to equator, reflected golden mirror rays progressively
 *   ignite right at the advancing white polar ice edges and bounce cleanly back into space!
 */
export function AlbedoRays({ stateRef, visualOrbitRef, cameraPreset }: AlbedoRaysProps) {
  const rootRef = useRef<THREE.Group>(null);
  const northRingRef = useRef<THREE.Mesh>(null);
  const southRingRef = useRef<THREE.Mesh>(null);
  const equatorRingRef = useRef<THREE.Mesh>(null);

  const inShaftRefs = useRef<(THREE.Mesh | null)[]>([]);
  const outShaftRefs = useRef<(THREE.Mesh | null)[]>([]);
  const pulseInRefs = useRef<(THREE.Mesh | null)[]>([]);
  const pulseOutRefs = useRef<(THREE.Mesh | null)[]>([]);
  const outArrowRefs = useRef<(THREE.Mesh | null)[]>([]);
  const hitDotRefs = useRef<(THREE.Mesh | null)[]>([]);

  const tmpTangent = useMemo(() => new THREE.Vector3(), []);
  const tmpUp = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const tmpHitPoint = useMemo(() => new THREE.Vector3(), []);
  const tmpNormal = useMemo(() => new THREE.Vector3(), []);
  const tmpInStart = useMemo(() => new THREE.Vector3(), []);
  const tmpInDir = useMemo(() => new THREE.Vector3(), []);
  const tmpOutDir = useMemo(() => new THREE.Vector3(), []);
  const tmpOutEnd = useMemo(() => new THREE.Vector3(), []);
  const tmpMid = useMemo(() => new THREE.Vector3(), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const unitY = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  const axialTiltRad = (23.44 * Math.PI) / 180;

  useFrame((r3fState) => {
    if (!rootRef.current) return;
    const sim = stateRef.current;
    const vOrbit = visualOrbitRef.current;

    const isVisible = cameraPreset === 3;
    rootRef.current.visible = isVisible;
    if (!isVisible) return;

    rootRef.current.position.copy(vOrbit.earthPos);

    const sunDir = vOrbit.sunDir;
    tmpTangent.crossVectors(tmpUp, sunDir).normalize();

    const iceCoverage = Math.max(0, Math.min(1, sim.climate.iceCoverage));
    const solarAlive = Math.max(0, Math.min(1, sim.climate.effectiveSolarFraction));
    const t = r3fState.clock.elapsedTime;

    // Subtle visual step-down on incoming rays as solarOutput drops from 100% -> 92%
    const dimFactor = THREE.MathUtils.clamp((solarAlive - 0.85) / 0.15, 0.35, 1.0);
    const inThickness = 0.78 + 0.32 * dimFactor;
    const inBrightness = (0.58 + 0.42 * dimFactor) * Math.min(1, solarAlive * 2.5);

    // Marching polar ice-cap latitude rings (fade in cleanly once ice begins advancing)
    const ringAlpha = THREE.MathUtils.smoothstep(iceCoverage, 0.015, 0.08);
    const iceFrontSinLat = THREE.MathUtils.lerp(0.94, 0.08, Math.pow(iceCoverage, 0.86));
    const ringRadius =
      Math.sqrt(Math.max(0.02, 1 - iceFrontSinLat * iceFrontSinLat)) * (EARTH_RADIUS * 1.055);
    const ringY = iceFrontSinLat * (EARTH_RADIUS * 1.055);

    if (northRingRef.current) {
      northRingRef.current.visible = ringAlpha > 0.01;
      northRingRef.current.position.set(0, ringY, 0);
      northRingRef.current.scale.setScalar(ringRadius);
      (northRingRef.current.material as THREE.MeshBasicMaterial).opacity = ringAlpha * 0.64;
    }
    if (southRingRef.current) {
      southRingRef.current.visible = ringAlpha > 0.01;
      southRingRef.current.position.set(0, -ringY, 0);
      southRingRef.current.scale.setScalar(ringRadius);
      (southRingRef.current.material as THREE.MeshBasicMaterial).opacity = ringAlpha * 0.64;
    }
    if (equatorRingRef.current) {
      equatorRingRef.current.scale.setScalar(EARTH_RADIUS * 1.055);
    }

    const surfaceR = EARTH_RADIUS * 1.06;
    const scale = EARTH_RADIUS / 1.65;
    const inLen = 2.05 * scale;

    for (let i = 0; i < RAY_DESCRIPTORS.length; i++) {
      const desc = RAY_DESCRIPTORS[i];

      // Progressive mirror reflection: 0 while open ocean absorbs light, ignites smoothly
      // as the advancing polar ice front sweeps across this ray's latitude band!
      const mirrorFactor = THREE.MathUtils.smoothstep(
        iceCoverage,
        desc.iceThreshold,
        desc.iceThreshold + 0.16,
      );

      // Anchor each ray slightly inside the active ice cap once frozen, or at its latitude band
      const sinLat = desc.sinLat;
      const cosLat = Math.sqrt(Math.max(0.01, 1 - sinLat * sinLat));
      const az = desc.azimuthOffset;

      tmpNormal
        .set(0, 0, 0)
        .addScaledVector(sunDir, Math.cos(az) * cosLat)
        .addScaledVector(tmpTangent, Math.sin(az) * cosLat)
        .addScaledVector(tmpUp, desc.latSign * sinLat)
        .normalize();

      tmpHitPoint.copy(tmpNormal).multiplyScalar(surfaceR);

      tmpInDir.copy(sunDir).negate();
      tmpInStart.copy(tmpHitPoint).addScaledVector(sunDir, inLen);

      const dotIN = tmpInDir.dot(tmpNormal);
      tmpOutDir
        .copy(tmpInDir)
        .addScaledVector(tmpNormal, -2 * dotIN)
        .normalize();

      const outLen = (1.55 + mirrorFactor * 0.85) * scale;
      tmpOutEnd.copy(tmpHitPoint).addScaledVector(tmpOutDir, outLen);

      // Calm cycle: 0..0.5 travels inward, 0.5..1.0 bounces outward (only if ice mirror active!)
      const cycle = (t * 0.52 + desc.phase) % 1;
      const isOutgoing = cycle >= 0.5;
      const segT = isOutgoing ? (cycle - 0.5) * 2 : cycle * 2;

      const reflectStrength = mirrorFactor * solarAlive;

      // Incoming solar ray shaft (always visible when sunlit, dims subtly 100% -> 92%)
      const inShaft = inShaftRefs.current[i];
      if (inShaft) {
        inShaft.visible = solarAlive > 0.02;
        tmpMid.addVectors(tmpInStart, tmpHitPoint).multiplyScalar(0.5);
        tmpQuat.setFromUnitVectors(unitY, tmpInDir);
        inShaft.position.copy(tmpMid);
        inShaft.quaternion.copy(tmpQuat);
        inShaft.scale.set(inThickness, inLen, inThickness);
        (inShaft.material as THREE.MeshBasicMaterial).opacity = 0.28 * inBrightness;
      }

      // Incoming animated solar photon pulse
      const pulseIn = pulseInRefs.current[i];
      if (pulseIn) {
        pulseIn.visible = !isOutgoing && solarAlive > 0.02;
        if (pulseIn.visible) {
          pulseIn.position.lerpVectors(tmpInStart, tmpHitPoint, segT);
          tmpQuat.setFromUnitVectors(unitY, tmpInDir);
          pulseIn.quaternion.copy(tmpQuat);
          pulseIn.scale.set(inThickness, 1, inThickness);
          (pulseIn.material as THREE.MeshBasicMaterial).opacity = 0.82 * inBrightness;
        }
      }

      // Outgoing reflected mirror shaft (HIDDEN at 0% ice -> progressively ignites with polar ice!)
      const outShaft = outShaftRefs.current[i];
      if (outShaft) {
        outShaft.visible = reflectStrength > 0.015;
        if (outShaft.visible) {
          tmpMid.addVectors(tmpHitPoint, tmpOutEnd).multiplyScalar(0.5);
          tmpQuat.setFromUnitVectors(unitY, tmpOutDir);
          outShaft.position.copy(tmpMid);
          outShaft.quaternion.copy(tmpQuat);
          outShaft.scale.set(1, outLen, 1);
          (outShaft.material as THREE.MeshBasicMaterial).opacity = reflectStrength * 0.50;
        }
      }

      // Outgoing reflected arrowhead
      const outArrow = outArrowRefs.current[i];
      if (outArrow) {
        outArrow.visible = reflectStrength > 0.015;
        if (outArrow.visible) {
          tmpQuat.setFromUnitVectors(unitY, tmpOutDir);
          outArrow.position.copy(tmpOutEnd);
          outArrow.quaternion.copy(tmpQuat);
          (outArrow.material as THREE.MeshBasicMaterial).opacity = reflectStrength * 0.90;
        }
      }

      // Outgoing bouncing photon pulse
      const pulseOut = pulseOutRefs.current[i];
      if (pulseOut) {
        pulseOut.visible = isOutgoing && reflectStrength > 0.015;
        if (pulseOut.visible) {
          pulseOut.position.lerpVectors(tmpHitPoint, tmpOutEnd, segT);
          tmpQuat.setFromUnitVectors(unitY, tmpOutDir);
          pulseOut.quaternion.copy(tmpQuat);
          (pulseOut.material as THREE.MeshBasicMaterial).opacity =
            (1 - segT * 0.35) * reflectStrength * 0.92;
        }
      }

      // Crisp reflection flash dot on the white ice surface when ray bounces
      const hitDot = hitDotRefs.current[i];
      if (hitDot) {
        const flash = Math.exp(-Math.pow((cycle - 0.5) / 0.14, 2));
        hitDot.visible = reflectStrength > 0.015 && flash > 0.04;
        if (hitDot.visible) {
          hitDot.position.copy(tmpHitPoint);
          hitDot.scale.setScalar(0.65 + flash * 0.72);
          (hitDot.material as THREE.MeshBasicMaterial).opacity = flash * reflectStrength * 0.85;
        }
      }
    }
  });

  return (
    <group ref={rootRef} name="albedo-rays-overlay" visible={false}>
      {/* Delicate polar latitude boundary rings tilted with Earth's axis */}
      <group rotation={[0, 0, -axialTiltRad]}>
        <mesh ref={northRingRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
          <ringGeometry args={[0.988, 1.012, 96]} />
          <meshBasicMaterial
            color="#D9A441"
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>

        <mesh ref={southRingRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
          <ringGeometry args={[0.988, 1.012, 96]} />
          <meshBasicMaterial
            color="#D9A441"
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>

        <mesh ref={equatorRingRef} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.994, 1.006, 96]} />
          <meshBasicMaterial
            color="#A8A49B"
            transparent
            opacity={0.18}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Incoming solar rays + progressively igniting ice-mirror bounce arrows */}
      {RAY_DESCRIPTORS.map((_, i) => (
        <group key={i}>
          <mesh
            ref={(el) => {
              inShaftRefs.current[i] = el;
            }}
          >
            <cylinderGeometry args={[0.0085, 0.0085, 1, 8, 1, true]} />
            <meshBasicMaterial
              color="#D9A441"
              transparent
              opacity={0.28}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>

          <mesh
            ref={(el) => {
              outShaftRefs.current[i] = el;
            }}
            visible={false}
          >
            <cylinderGeometry args={[0.0095, 0.0095, 1, 8, 1, true]} />
            <meshBasicMaterial
              color="#F8D07A"
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>

          <mesh
            ref={(el) => {
              pulseInRefs.current[i] = el;
            }}
          >
            <cylinderGeometry args={[0.014, 0.014, 0.25, 10]} />
            <meshBasicMaterial
              color="#E8B95C"
              transparent
              opacity={0.82}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>

          <mesh
            ref={(el) => {
              pulseOutRefs.current[i] = el;
            }}
            visible={false}
          >
            <cylinderGeometry args={[0.015, 0.015, 0.28, 10]} />
            <meshBasicMaterial
              color="#F8D07A"
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>

          <mesh
            ref={(el) => {
              outArrowRefs.current[i] = el;
            }}
            visible={false}
          >
            <coneGeometry args={[0.042, 0.14, 12]} />
            <meshBasicMaterial
              color="#F8D07A"
              transparent
              opacity={0}
              depthWrite={false}
            />
          </mesh>

          <mesh
            ref={(el) => {
              hitDotRefs.current[i] = el;
            }}
            visible={false}
          >
            <sphereGeometry args={[0.036, 12, 10]} />
            <meshBasicMaterial
              color="#F8D07A"
              transparent
              opacity={0}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
