import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { getSceneDelta } from './captureClock';
import * as THREE from 'three';
import type { CameraPreset, SimulationState } from '../physics/types';
import {
  ORBIT_NORMAL,
  ORBIT_OMEGA_VIS,
  ORBIT_U,
  ORBIT_V,
  ORBIT_VISUAL_RADIUS,
  V_SUN_VIS,
  evalTiltedOrbitPosition,
  type VisualOrbitState,
} from './proceduralFallback';

export interface CausalWaveProps {
  stateRef: MutableRefObject<SimulationState>;
  visualOrbitRef: MutableRefObject<VisualOrbitState>;
  cameraPreset: CameraPreset;
}

const WAVE_VERTEX = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = normalize(position);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WAVE_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uTime;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(abs(dot(normalize(vNormalWorld), viewDir)), 0.0, 1.0);
    float fresnel = pow(max(1.0 - ndotv, 0.0001), 2.45);

    float ripple = 0.90 + 0.10 * sin(vLocalPos.y * 11.0 - uTime * 2.2);
    float equatorAccent = exp(-vLocalPos.y * vLocalPos.y * 22.0) * 0.36;

    vec3 warmGold = vec3(0.973, 0.816, 0.478); // #F8D07A
    vec3 causalCyan = vec3(0.32, 0.80, 0.90);
    vec3 col = mix(causalCyan, warmGold, smoothstep(0.25, 0.88, fresnel + equatorAccent * 0.5));

    float energy = (fresnel * 1.08 + equatorAccent * 0.52) * ripple;
    vec3 hdrCol = col * (1.18 + 0.34 * fresnel);
    float alpha = clamp(energy * uOpacity, 0.0, 0.82);

    gl_FragColor = vec4(hdrCol, alpha);
  }
`;

const HELIX_RIBBON_VERTEX = /* glsl */ `
  attribute float aProgress;
  attribute float aSide;
  attribute float aEscapeFlag;

  varying float vProgress;
  varying float vSide;
  varying float vEscapeFlag;

  void main() {
    vProgress = aProgress;
    vSide = aSide;
    vEscapeFlag = aEscapeFlag;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HELIX_RIBBON_FRAGMENT = /* glsl */ `
  varying float vProgress;
  varying float vSide;
  varying float vEscapeFlag;

  void main() {
    // Soft anti-aliased cross-section (thick readable glowing core on mobile screens)
    float core = exp(-vSide * vSide * 5.2) * smoothstep(1.0, 0.65, abs(vSide));
    // Smooth fade from oldest tail (0) -> bright live head at Earth (1)
    float alongFade = pow(smoothstep(0.0, 0.96, vProgress), 1.25);

    // Bound helix: refined cyan-gold editorial spiral; Unbound inertial escape: crisp bright gold-cyan beam
    vec3 helixTailCol = vec3(0.32, 0.72, 0.88);
    vec3 helixHeadCol = vec3(0.90, 0.78, 0.48);
    vec3 boundCol = mix(helixTailCol, helixHeadCol, smoothstep(0.45, 1.0, vProgress));
    vec3 escapeCol = mix(vec3(0.42, 0.88, 0.96), vec3(0.98, 0.84, 0.50), smoothstep(0.55, 1.0, vProgress));

    vec3 col = mix(boundCol, escapeCol, vEscapeFlag);
    float gain = mix(1.02, 1.22, vEscapeFlag) * (0.75 + 0.35 * core);
    float alpha = core * alongFade * mix(0.76, 0.95, vEscapeFlag);

    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col * gain, alpha);
  }
`;

/** Number of samples along Earth's 3D helical-to-escape ribbon (~17s of galactic history) */
const TRAIL_SAMPLES = 260;
const TRAIL_DT = 0.065; // seconds between recorded samples (~16.9s = ~44 units of -X corkscrew!)

export function CausalWave({ stateRef, visualOrbitRef, cameraPreset }: CausalWaveProps) {
  const { camera } = useThree();

  const orbitalRootRef = useRef<THREE.Group>(null);
  const waveSphereRef = useRef<THREE.Mesh>(null);
  const wavePlaneRingRef = useRef<THREE.Mesh>(null);
  const waveMatRef = useRef<THREE.ShaderMaterial>(null);
  const impactRingRef = useRef<THREE.Mesh>(null);
  const escapeArrowRef = useRef<THREE.Mesh>(null);
  const releaseNodeRef = useRef<THREE.Mesh>(null);

  // Trail sample storage (oldest at index 0, newest at TRAIL_SAMPLES - 1)
  const trailPtsRef = useRef<THREE.Vector3[]>(
    Array.from({ length: TRAIL_SAMPLES }, () => new THREE.Vector3()),
  );
  const trailEscapeRef = useRef<Float32Array>(new Float32Array(TRAIL_SAMPLES));
  const sampleAccumRef = useRef<number>(0);
  const lastResetVersionRef = useRef<number>(-1);

  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpTangent = useMemo(() => new THREE.Vector3(), []);
  const tmpViewDir = useMemo(() => new THREE.Vector3(), []);
  const tmpSide = useMemo(() => new THREE.Vector3(), []);
  const tmpEscapeDir = useMemo(() => new THREE.Vector3(), []);
  const unitY = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const unitZ = useMemo(() => new THREE.Vector3(0, 0, 1), []);

  // Precompute quaternion orienting XY RingGeometry onto the 60.2°-tilted orbital plane
  const tiltedPlaneQuat = useMemo(() => {
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(unitZ, ORBIT_NORMAL);
    return q;
  }, [unitZ]);

  // Subtle moving circular orbital reference track in the exact 60.2°-tilted plane
  const orbitRing = useMemo(() => {
    const segments = 192;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push(evalTiltedOrbitPosition(a, ORBIT_VISUAL_RADIUS, new THREE.Vector3()));
    }
    const geom = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: '#D9A441',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const line = new THREE.Line(geom, mat);
    return { line, geom, mat };
  }, []);

  // Pre-allocated dynamic camera-facing triangle-strip ribbon for Earth's 3D helical + escape trail
  const ribbonMeshData = useMemo(() => {
    const vertCount = TRAIL_SAMPLES * 2;
    const positions = new Float32Array(vertCount * 3);
    const progress = new Float32Array(vertCount);
    const side = new Float32Array(vertCount);
    const escapeFlag = new Float32Array(vertCount);
    const indices: number[] = [];

    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const p = i / (TRAIL_SAMPLES - 1);
      progress[i * 2] = p;
      progress[i * 2 + 1] = p;
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
      if (i < TRAIL_SAMPLES - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geom = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const escAttr = new THREE.BufferAttribute(escapeFlag, 1);
    escAttr.setUsage(THREE.DynamicDrawUsage);

    geom.setAttribute('position', posAttr);
    geom.setAttribute('aProgress', new THREE.BufferAttribute(progress, 1));
    geom.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    geom.setAttribute('aEscapeFlag', escAttr);
    geom.setIndex(indices);

    const mat = new THREE.ShaderMaterial({
      vertexShader: HELIX_RIBBON_VERTEX,
      fragmentShader: HELIX_RIBBON_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    return { geom, mat, posAttr, escAttr };
  }, []);

  useEffect(() => {
    return () => {
      orbitRing.geom.dispose();
      orbitRing.mat.dispose();
      ribbonMeshData.geom.dispose();
      ribbonMeshData.mat.dispose();
    };
  }, [orbitRing, ribbonMeshData]);

  const waveUniforms = useMemo(
    () => ({
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    }),
    [],
  );

  // Seed trail with an exact analytical 3D corkscrew helix so Beat 1 starts majestically formed!
  const seedHelicalTrail = (currentAngle: number) => {
    const pts = trailPtsRef.current;
    const esc = trailEscapeRef.current;
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const age = (TRAIL_SAMPLES - 1 - i) * TRAIL_DT;
      const pastAngle = currentAngle - ORBIT_OMEGA_VIS * age;
      evalTiltedOrbitPosition(pastAngle, ORBIT_VISUAL_RADIUS, pts[i]);
      pts[i].x -= V_SUN_VIS * age;
      esc[i] = 0;
    }
    sampleAccumRef.current = 0;
  };

  useFrame((r3fState, delta) => {
    const showOrbitalGuides = cameraPreset === 1;
    if (orbitalRootRef.current) {
      orbitalRootRef.current.visible = showOrbitalGuides;
    }

    const vOrbit = visualOrbitRef.current;

    // Re-seed analytical 3D helical corkscrew on mount or fresh Beat 1 replay
    if (lastResetVersionRef.current !== vOrbit.trailResetVersion) {
      lastResetVersionRef.current = vOrbit.trailResetVersion;
      seedHelicalTrail(vOrbit.visualAngleRad);
    }

    if (!showOrbitalGuides) return;

    const dt = getSceneDelta(delta);
    const sim = stateRef.current;
    const orbit = sim.orbit;
    const zeroSolarActive = sim.config.zeroSolarActive;
    const progress = orbit.causalProgress;
    const isUnbound = vOrbit.isUnbound;

    // 1. Subtle 60.2°-tilted orbital reference circle dims into a ghost ring after 08:19
    orbitRing.mat.opacity = isUnbound ? 0.11 : 0.24;
    orbitRing.mat.color.set(isUnbound ? '#A8A49B' : '#D9A441');

    // 2. Advect all historical 3D helical/escape trail points backward (-X) by galacticDelta
    const pts = trailPtsRef.current;
    const esc = trailEscapeRef.current;
    const dx = vOrbit.galacticDelta;
    if (dx > 0) {
      for (let i = 0; i < TRAIL_SAMPLES - 1; i++) {
        pts[i].x -= dx;
      }
      sampleAccumRef.current += dt;
      while (sampleAccumRef.current >= TRAIL_DT) {
        sampleAccumRef.current -= TRAIL_DT;
        // Shift ring buffer left by 1
        for (let i = 0; i < TRAIL_SAMPLES - 1; i++) {
          pts[i].copy(pts[i + 1]);
          esc[i] = esc[i + 1];
        }
      }
    }
    // Always lock newest trail tip precisely to Earth's live 3D position
    pts[TRAIL_SAMPLES - 1].copy(vOrbit.earthPos);
    esc[TRAIL_SAMPLES - 1] = isUnbound ? 1 : 0;

    // Build camera-facing glowing 3D ribbon geometry in place (zero allocations!)
    const posArr = ribbonMeshData.posAttr.array as Float32Array;
    const escArr = ribbonMeshData.escAttr.array as Float32Array;
    const camPos = camera.position;

    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const curr = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(TRAIL_SAMPLES - 1, i + 1)];

      tmpTangent.subVectors(next, prev);
      if (tmpTangent.lengthSq() < 1e-8) {
        tmpTangent.set(1, 0, 0);
      } else {
        tmpTangent.normalize();
      }

      tmpViewDir.subVectors(camPos, curr).normalize();
      tmpSide.crossVectors(tmpTangent, tmpViewDir);
      if (tmpSide.lengthSq() < 1e-6) {
        tmpSide.copy(ORBIT_V);
      } else {
        tmpSide.normalize();
      }

      const p = i / (TRAIL_SAMPLES - 1);
      const isEsc = esc[i];
      // Taper smoothly from slender tail to crisp readable glowing ribbon near Earth
      const halfWidth = (0.14 + 0.24 * p) * (isEsc > 0.5 ? 1.22 : 1.0);

      const idx6 = i * 6;
      posArr[idx6] = curr.x - tmpSide.x * halfWidth;
      posArr[idx6 + 1] = curr.y - tmpSide.y * halfWidth;
      posArr[idx6 + 2] = curr.z - tmpSide.z * halfWidth;
      posArr[idx6 + 3] = curr.x + tmpSide.x * halfWidth;
      posArr[idx6 + 4] = curr.y + tmpSide.y * halfWidth;
      posArr[idx6 + 5] = curr.z + tmpSide.z * halfWidth;

      escArr[i * 2] = isEsc;
      escArr[i * 2 + 1] = isEsc;
    }
    ribbonMeshData.posAttr.needsUpdate = true;
    ribbonMeshData.escAttr.needsUpdate = true;

    // 3. Expanding relativistic causal shockwave sphere: radius = causalProgress * ORBIT_VISUAL_RADIUS
    const showWave = zeroSolarActive && progress > 0.0005 && progress < 2.55;
    if (waveSphereRef.current && wavePlaneRingRef.current && waveMatRef.current) {
      waveSphereRef.current.visible = showWave;
      wavePlaneRingRef.current.visible = showWave;

      if (showWave) {
        const radius = Math.max(0.05, progress * ORBIT_VISUAL_RADIUS);
        waveSphereRef.current.scale.setScalar(radius);
        wavePlaneRingRef.current.scale.setScalar(radius);

        const fadeIn = Math.min(1, progress * 10);
        const fadeOut = progress <= 1.05 ? 1 : Math.max(0, 1 - (progress - 1.05) / 1.45);
        const opacity = fadeIn * fadeOut * 0.84;

        waveMatRef.current.uniforms.uOpacity.value = opacity;
        waveMatRef.current.uniforms.uTime.value = r3fState.clock.elapsedTime;

        const eqMat = wavePlaneRingRef.current.material as THREE.MeshBasicMaterial;
        eqMat.opacity = fadeIn * fadeOut * 0.72;
      }
    }

    // 4. Arrival flash ring right at Earth's release point when causalProgress crosses 1.0
    if (impactRingRef.current) {
      const sinceHit = progress - 1.0;
      const showImpact = zeroSolarActive && sinceHit >= 0 && sinceHit < 0.85;
      impactRingRef.current.visible = showImpact;
      if (showImpact) {
        impactRingRef.current.position.copy(vOrbit.releasePos);
        const expand = 1.1 + sinceHit * 5.2;
        impactRingRef.current.scale.setScalar(expand);
        const mat = impactRingRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, (1 - sinceHit / 0.85) * 0.82);
      }
    }

    // 5. Release anchor ring on the ghost orbit + crisp 30 km/s directional arrowhead leading Earth
    if (releaseNodeRef.current) {
      releaseNodeRef.current.visible = isUnbound;
      if (isUnbound) {
        releaseNodeRef.current.position.copy(vOrbit.releasePos);
      }
    }

    if (escapeArrowRef.current) {
      escapeArrowRef.current.visible = isUnbound;
      if (isUnbound) {
        // Point along Earth's exact Galilean inertial escape velocity (v_orbit + V_sun)
        tmpEscapeDir
          .copy(vOrbit.releaseTangent)
          .multiplyScalar(ORBIT_VISUAL_RADIUS * ORBIT_OMEGA_VIS);
        tmpEscapeDir.x += V_SUN_VIS;
        tmpEscapeDir.normalize();
        tmpQuat.setFromUnitVectors(unitY, tmpEscapeDir);
        escapeArrowRef.current.position
          .copy(vOrbit.earthPos)
          .addScaledVector(tmpEscapeDir, 2.25);
        escapeArrowRef.current.quaternion.copy(tmpQuat);
      }
    }
  });

  // Unused export reference guard (ORBIT_U used via evalTiltedOrbitPosition)
  void ORBIT_U;

  return (
    <group ref={orbitalRootRef} name="orbital-and-causal-wave">
      {/* Subtle 60.2°-tilted moving orbital reference circle */}
      <primitive object={orbitRing.line} />

      {/* Glowing 3D helical corkscrew ribbon -> seamless straight inertial escape beam */}
      <mesh
        geometry={ribbonMeshData.geom}
        material={ribbonMeshData.mat}
        frustumCulled={false}
        renderOrder={3}
      />

      {/* Expanding relativistic causal shockwave sphere (radius = causalProgress * 16.5) */}
      <mesh ref={waveSphereRef} visible={false} renderOrder={4}>
        <sphereGeometry args={[1, 64, 48]} />
        <shaderMaterial
          ref={waveMatRef}
          vertexShader={WAVE_VERTEX}
          fragmentShader={WAVE_FRAGMENT}
          uniforms={waveUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>

      {/* Crisp causal wavefront intersection ring lying in the 60.2°-tilted orbital plane */}
      <mesh
        ref={wavePlaneRingRef}
        quaternion={tiltedPlaneQuat}
        visible={false}
        renderOrder={5}
      >
        <ringGeometry args={[0.986, 1.014, 128]} />
        <meshBasicMaterial
          color="#9CE6F0"
          transparent
          opacity={0.72}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* Brief arrival flash ring at Earth's release point at 08:19 */}
      <mesh
        ref={impactRingRef}
        quaternion={tiltedPlaneQuat}
        visible={false}
        renderOrder={6}
      >
        <ringGeometry args={[0.84, 1.0, 64]} />
        <meshBasicMaterial
          color="#F8D07A"
          transparent
          opacity={0.8}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* Release point anchor ring on the ghost circular orbit */}
      <mesh
        ref={releaseNodeRef}
        quaternion={tiltedPlaneQuat}
        visible={false}
        renderOrder={5}
      >
        <ringGeometry args={[0.42, 0.68, 36]} />
        <meshBasicMaterial
          color="#F8D07A"
          transparent
          opacity={0.82}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      {/* Crisp 30 km/s inertial escape arrowhead leading ahead of Earth */}
      <mesh ref={escapeArrowRef} visible={false} renderOrder={6}>
        <coneGeometry args={[0.42, 1.45, 16]} />
        <meshBasicMaterial
          color="#F8D07A"
          transparent
          opacity={0.95}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
