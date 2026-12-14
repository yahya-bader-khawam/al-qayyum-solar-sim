import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { getSceneDelta } from './captureClock';
import * as THREE from 'three';
import type { CameraPreset, SimulationState } from '../physics/types';
import { SUN_RADIUS } from './proceduralFallback';

export interface SunMeshProps {
  stateRef: MutableRefObject<SimulationState>;
  cameraPreset: CameraPreset;
}

const PHOTOSPHERE_VERTEX = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

  void main() {
    vLocalPos = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PHOTOSPHERE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uDissolve;

  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float value = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 5; i++) {
      value += amp * noise(p);
      p = p * 2.12 + vec3(1.7, -2.3, 1.1);
      amp *= 0.5;
    }
    return value;
  }

  void main() {
    if (uDissolve >= 0.998) discard;

    vec3 p = vLocalPos * 5.2;
    float drift = uTime * 0.20;

    // Animated multi-scale solar granulation + convective supercells
    vec3 warp = vec3(
      fbm(p + vec3(drift, -drift * 0.6, 0.0)),
      fbm(p + vec3(-drift * 0.5, drift * 0.9, 4.2)),
      fbm(p + vec3(2.1, drift * 0.4, -drift * 0.7))
    );
    float granules = fbm(p * 1.9 + warp * 1.35);
    float fineCells = noise(vLocalPos * 26.0 + vec3(uTime * 0.55, -uTime * 0.35, uTime * 0.25));
    float activity = clamp(granules * 0.78 + fineCells * 0.22, 0.0, 1.0);

    // 3D volumetric FBM erosion mask for the 2.2s solar dissolve effect
    float dissolveField = fbm(vLocalPos * 3.6 + warp * 0.65 + vec3(0.0, uTime * 0.12, 0.0));
    float normField = clamp((dissolveField - 0.18) / 0.68, 0.0, 1.0);
    float dissolveThreshold = uDissolve * 1.18 - 0.06;
    float edgeDist = normField - dissolveThreshold;

    float maskAlpha = smoothstep(0.0, 0.11, edgeDist);
    float tailFade = 1.0 - smoothstep(0.84, 1.0, uDissolve);
    float alpha = maskAlpha * tailFade;
    if (alpha < 0.004) discard;

    // Physical limb darkening
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 worldNormal = normalize(vLocalPos);
    float ndotv = clamp(abs(dot(worldNormal, viewDir)), 0.0001, 1.0);
    float limb = pow(ndotv, 0.48);

    // Obsidian Gold editorial solar palette (#FFF2C9 -> #F8D07A -> #E89B3C -> #D9A441)
    vec3 coreWhite = vec3(1.0, 0.955, 0.81);
    vec3 brightGold = vec3(0.973, 0.816, 0.478);
    vec3 deepAmber = vec3(0.910, 0.608, 0.235);
    vec3 emberEdge = vec3(0.82, 0.32, 0.12);

    vec3 surface = mix(deepAmber, brightGold, smoothstep(0.28, 0.72, activity));
    surface = mix(surface, coreWhite, smoothstep(0.68, 0.94, activity) * limb);
    surface = mix(vec3(0.76, 0.42, 0.14), surface, smoothstep(0.0, 0.75, limb));

    float dissolveActive = smoothstep(0.01, 0.12, uDissolve);
    float emberBand = (1.0 - smoothstep(0.02, 0.24, edgeDist)) * dissolveActive;
    surface = mix(surface, mix(deepAmber, emberEdge, 0.55), uDissolve * 0.65);
    surface = mix(surface, emberEdge * 1.45, emberBand * 0.85);

    float livingEnergy = mix(1.0, 0.58, uDissolve);
    float hdrGain = (1.36 + 0.48 * limb + 0.32 * activity + 0.42 * emberBand) * uIntensity * livingEnergy;
    vec3 finalColor = surface * hdrGain;

    gl_FragColor = vec4(finalColor, alpha);
  }
`;

const CORONA_VERTEX = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalDir;

  void main() {
    vLocalDir = normalize(position);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CORONA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uDissolve;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  void main() {
    float coronaPresence = 1.0 - smoothstep(0.05, 0.96, uDissolve);
    if (coronaPresence < 0.004) discard;

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(abs(dot(normalize(vNormalWorld), viewDir)), 0.0001, 1.0);

    // Soft volumetric falloff extending cleanly out to ~6.6 units
    float falloff = pow(ndotv, 2.65);
    float wisp = noise(vLocalDir * 5.8 + vec3(uTime * 0.16, -uTime * 0.11, uTime * 0.13));
    float rays = 0.76 + 0.24 * wisp;
    float dissolveMask = smoothstep(uDissolve * 0.82 - 0.15, uDissolve * 0.82 + 0.28, wisp);
    float combinedFade = coronaPresence * mix(1.0, dissolveMask, smoothstep(0.0, 0.35, uDissolve));

    vec3 innerCol = vec3(0.973, 0.816, 0.478);
    vec3 outerCol = vec3(0.851, 0.643, 0.255);
    vec3 emberCol = vec3(0.86, 0.40, 0.16);
    vec3 col = mix(outerCol, innerCol, pow(ndotv, 1.35));
    col = mix(col, emberCol, uDissolve * 0.72);

    float alpha = falloff * rays * 0.66 * uIntensity * combinedFade;
    gl_FragColor = vec4(col * (1.20 * uIntensity * combinedFade), alpha);
  }
`;

const SOLAR_WAKE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SOLAR_WAKE_FRAGMENT = /* glsl */ `
  uniform float uLivingFactor;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    // Cylinder UV.y: 0 = far galactic tail (-X), 1 = Sun center [0,0,0]
    float headFade = smoothstep(1.0, 0.88, vUv.y);
    float tailFade = pow(smoothstep(0.0, 0.92, vUv.y), 1.75);

    // Subtle soft glowing galactic flow along -X
    float flow = 0.88 + 0.12 * sin(vUv.y * 22.0 + uTime * 2.2);

    // Living golden-amber wake transitions to faint ghostly dashed path when Sun dissolves
    vec3 goldWake = vec3(0.95, 0.72, 0.34);
    vec3 ghostWake = vec3(0.66, 0.56, 0.36);
    vec3 col = mix(ghostWake, goldWake, uLivingFactor);

    float ghostDash = 0.45 + 0.55 * smoothstep(-0.15, 0.25, sin(vUv.y * 65.0 + uTime * 3.8));
    float pattern = mix(ghostDash * 0.36, flow, uLivingFactor);

    float alpha = tailFade * headFade * pattern * mix(0.24, 0.44, uLivingFactor);
    gl_FragColor = vec4(col * mix(0.85, 1.08, uLivingFactor), alpha);
  }
`;

export function SunMesh({ stateRef, cameraPreset }: SunMeshProps) {
  const rootRef = useRef<THREE.Group>(null);
  const groupRef = useRef<THREE.Group>(null);
  const coronaMeshRef = useRef<THREE.Mesh>(null);
  const photoMatRef = useRef<THREE.ShaderMaterial>(null);
  const coronaMatRef = useRef<THREE.ShaderMaterial>(null);
  const wakeMeshRef = useRef<THREE.Mesh>(null);
  const wakeMatRef = useRef<THREE.ShaderMaterial>(null);
  const ghostGroupRef = useRef<THREE.Group>(null);
  const ghostInnerMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const dissolveRef = useRef<number>(stateRef.current.config.zeroSolarActive ? 1 : 0);
  const effectiveOutputRef = useRef<number>(
    stateRef.current.config.zeroSolarActive ? 0 : stateRef.current.config.solarOutput,
  );
  const prevZeroSolarRef = useRef<boolean>(stateRef.current.config.zeroSolarActive);
  const prevCausalElapsedRef = useRef<number>(stateRef.current.causalElapsedSeconds);

  // Subtle dashed ghost origin sphere/ring left at [0, 0, 0] once the Sun dissolves ("orbiting a ghost")
  const ghostCircleLine = useMemo(() => {
    const segments = 96;
    const pts: THREE.Vector3[] = [];
    const r = SUN_RADIUS * 0.62;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push(new THREE.Vector3(0, Math.sin(a) * r, Math.cos(a) * r));
    }
    const geom = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({
      color: '#D9A441',
      dashSize: 0.65,
      gapSize: 0.48,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const line = new THREE.Line(geom, mat);
    line.computeLineDistances();
    return { line, mat, geom };
  }, []);

  useEffect(() => {
    return () => {
      ghostCircleLine.geom.dispose();
      ghostCircleLine.mat.dispose();
    };
  }, [ghostCircleLine]);

  const photoUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: 1 },
      uDissolve: { value: 0 },
    }),
    [],
  );

  const coronaUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: 1 },
      uDissolve: { value: 0 },
    }),
    [],
  );

  const wakeUniforms = useMemo(
    () => ({
      uLivingFactor: { value: 1 },
      uTime: { value: 0 },
    }),
    [],
  );

  useFrame((r3fState, delta) => {
    const dt = getSceneDelta(delta);
    const sim = stateRef.current;
    const zeroSolarActive = sim.config.zeroSolarActive;
    const solarOutput = sim.config.solarOutput;

    const shouldDissolve = zeroSolarActive || solarOutput <= 0.001;
    const targetDissolve = shouldDissolve ? 1 : 0;
    const causalElapsed = sim.causalElapsedSeconds;

    const wasReplayOrFreshStart =
      shouldDissolve &&
      causalElapsed < 5.0 &&
      (!prevZeroSolarRef.current || causalElapsed < prevCausalElapsedRef.current - 1.0);

    prevZeroSolarRef.current = shouldDissolve;
    prevCausalElapsedRef.current = causalElapsed;

    if (wasReplayOrFreshStart) {
      dissolveRef.current = 0;
    } else if (shouldDissolve && causalElapsed > 450 && dissolveRef.current < 0.99) {
      dissolveRef.current = 1;
    } else {
      const duration = shouldDissolve ? 2.2 : 1.5;
      const step = dt / duration;
      if (dissolveRef.current < targetDissolve) {
        dissolveRef.current = Math.min(targetDissolve, dissolveRef.current + step);
      } else if (dissolveRef.current > targetDissolve) {
        dissolveRef.current = Math.max(targetDissolve, dissolveRef.current - step);
      }
    }

    const d = dissolveRef.current;
    const easedDissolve = d * d * (3 - 2 * d);

    // Hide the massive R=4.8 Sun outside Camera 1 so it never photobombs hero Earth close-ups (Cameras 2/3/4)
    const showSunSystem = cameraPreset === 1;
    if (rootRef.current) {
      rootRef.current.visible = showSunSystem;
    }
    if (!showSunSystem) return;

    const targetOut = shouldDissolve ? 1.0 : Math.max(0.1, solarOutput);
    effectiveOutputRef.current +=
      (targetOut - effectiveOutputRef.current) * (1 - Math.exp(-7 * dt));
    const radianceScale = 0.45 + 0.55 * effectiveOutputRef.current;

    if (groupRef.current) {
      groupRef.current.visible = easedDissolve < 0.998;
      groupRef.current.scale.setScalar(1.0 + easedDissolve * 0.10);
    }

    if (coronaMeshRef.current) {
      coronaMeshRef.current.scale.setScalar(1.0 + easedDissolve * 0.22);
    }

    if (photoMatRef.current) {
      photoMatRef.current.uniforms.uTime.value = r3fState.clock.elapsedTime;
      photoMatRef.current.uniforms.uIntensity.value = radianceScale;
      photoMatRef.current.uniforms.uDissolve.value = easedDissolve;
    }

    if (coronaMatRef.current) {
      coronaMatRef.current.uniforms.uTime.value = r3fState.clock.elapsedTime;
      coronaMatRef.current.uniforms.uIntensity.value = radianceScale;
      coronaMatRef.current.uniforms.uDissolve.value = easedDissolve;
    }

    // Golden galactic solar path wake trailing behind the moving Sun along -X (Camera 1 only)
    if (wakeMeshRef.current && wakeMatRef.current) {
      wakeMeshRef.current.visible = cameraPreset === 1;
      wakeMatRef.current.uniforms.uLivingFactor.value = 1 - easedDissolve;
      wakeMatRef.current.uniforms.uTime.value = r3fState.clock.elapsedTime;
    }

    // Subtle dashed ghost origin ring at [0,0,0] once the Sun dissolves (Camera 1 only)
    if (ghostGroupRef.current) {
      const ghostFade = THREE.MathUtils.smoothstep(easedDissolve, 0.55, 1.0);
      ghostGroupRef.current.visible = cameraPreset === 1 && ghostFade > 0.01;
      ghostCircleLine.mat.opacity = ghostFade * 0.36;
      if (ghostInnerMatRef.current) {
        ghostInnerMatRef.current.opacity = ghostFade * 0.24;
      }
    }
  });

  return (
    <group ref={rootRef} name="solar-origin" position={[0, 0, 0]}>
      <group ref={groupRef}>
        {/* Commanding Sun photosphere (R = 4.8) with granulation & 2.2s volumetric dissolve */}
        <mesh renderOrder={2}>
          <sphereGeometry args={[SUN_RADIUS, 72, 54]} />
          <shaderMaterial
            ref={photoMatRef}
            vertexShader={PHOTOSPHERE_VERTEX}
            fragmentShader={PHOTOSPHERE_FRAGMENT}
            uniforms={photoUniforms}
            transparent
            side={THREE.DoubleSide}
            depthWrite={true}
            toneMapped={false}
          />
        </mesh>

        {/* Soft volumetric HDR corona shell extending gently to ~6.6 units */}
        <mesh ref={coronaMeshRef} renderOrder={3}>
          <sphereGeometry args={[SUN_RADIUS * 1.38, 48, 36]} />
          <shaderMaterial
            ref={coronaMatRef}
            vertexShader={CORONA_VERTEX}
            fragmentShader={CORONA_FRAGMENT}
            uniforms={coronaUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.BackSide}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Sleek golden solar galactic flight wake trailing along -X behind the moving Sun */}
      <mesh
        ref={wakeMeshRef}
        position={[-34, 0, 0]}
        rotation={[0, 0, -Math.PI / 2]}
        renderOrder={1}
      >
        <cylinderGeometry args={[0.38, 0.14, 68, 16, 1, true]} />
        <shaderMaterial
          ref={wakeMatRef}
          vertexShader={SOLAR_WAKE_VERTEX}
          fragmentShader={SOLAR_WAKE_FRAGMENT}
          uniforms={wakeUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>

      {/* Subtle dashed ghost origin marker left behind once the Sun dissolves ("orbiting a ghost") */}
      <group ref={ghostGroupRef} visible={false}>
        <primitive object={ghostCircleLine.line} />
        <mesh rotation={[0, Math.PI / 2, 0]}>
          <ringGeometry args={[0.32, 0.46, 36]} />
          <meshBasicMaterial
            ref={ghostInnerMatRef}
            color="#D9A441"
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      </group>
    </group>
  );
}
