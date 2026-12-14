import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CameraPreset } from '../physics/types';
import type { VisualOrbitState } from './proceduralFallback';

export interface StarfieldProps {
  visualOrbitRef: MutableRefObject<VisualOrbitState>;
  cameraPreset: CameraPreset;
}

const STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;

  uniform float uTime;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vBrightness;

  void main() {
    vColor = aColor;
    vBrightness = 0.94 + 0.06 * sin(uTime * 0.42 + aPhase);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float size = aSize * uPixelRatio * (270.0 / max(-mvPosition.z, 1.0));
    gl_PointSize = clamp(size, 1.5, 4.2);
  }
`;

/**
 * 3D parallax streaming star field active in Camera 1 so the viewer visibly feels
 * the Sun and helical Earth hurtling through the Milky Way at ~230 km/s!
 * Wraps seamlessly inside [-210, +210] along X with smooth spherical edge fade
 * so there is ZERO pop-in and ZERO float32 precision drift.
 */
const PARALLAX_STAR_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aParallax;

  uniform float uGalacticOffset;
  uniform float uPixelRatio;
  uniform float uVisibility;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    // Stream stars smoothly backward (-X) proportional to depth parallax
    float span = 420.0;
    float shiftedX = mod(p.x - uGalacticOffset * aParallax + 210.0, span) - 210.0;
    p.x = shiftedX;

    // Fade gently near box X boundaries and near the solar system inner core
    float xEdge = 1.0 - smoothstep(145.0, 205.0, abs(shiftedX));
    float innerClear = smoothstep(26.0, 48.0, length(p));
    vAlpha = xEdge * innerClear * uVisibility;
    vColor = aColor;

    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float size = aSize * uPixelRatio * (150.0 / max(-mvPosition.z, 1.0));
    gl_PointSize = clamp(size, 1.5, 4.6);
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vBrightness;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d2 = dot(uv, uv);
    if (d2 > 0.25) discard;
    float psf = exp(-d2 * 18.0) * smoothstep(0.25, 0.08, d2);
    float alpha = psf * vBrightness;
    gl_FragColor = vec4(vColor * alpha, alpha);
  }
`;

const PARALLAX_STAR_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float d2 = dot(uv, uv);
    if (d2 > 0.25) discard;
    float psf = exp(-d2 * 16.0) * smoothstep(0.25, 0.08, d2);
    float alpha = psf * vAlpha;
    gl_FragColor = vec4(vColor * alpha, alpha);
  }
`;

const MILKY_WAY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MILKY_WAY_FRAGMENT = /* glsl */ `
  varying vec3 vDir;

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

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.08 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 gAxis = normalize(vec3(0.42, 0.81, -0.41));
    float planeDist = abs(dot(vDir, gAxis));
    float band = exp(-planeDist * planeDist * 13.5);

    float n1 = fbm(vDir * 4.2);
    float n2 = fbm(vDir * 9.5 + vec3(2.4, -1.7, 3.1));
    float dustRift = smoothstep(0.42, 0.68, fbm(vDir * 7.2 + vec3(0.0, 4.1, 0.0)));

    float glow = band * smoothstep(0.28, 0.85, n1) * (0.65 + 0.35 * n2);
    glow *= (1.0 - 0.58 * dustRift * exp(-planeDist * planeDist * 45.0));

    vec3 deepVoid = vec3(0.0196, 0.0235, 0.0314); // #050608
    vec3 galacticCool = vec3(0.070, 0.090, 0.138);
    vec3 galacticWarm = vec3(0.130, 0.108, 0.078);
    vec3 bandColor = mix(galacticCool, galacticWarm, smoothstep(0.45, 0.78, n2));

    vec3 col = deepVoid + bandColor * glow * 0.38;
    gl_FragColor = vec4(col, 1.0);
  }
`;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function Starfield({ visualOrbitRef, cameraPreset }: StarfieldProps) {
  const deepMatRef = useRef<THREE.ShaderMaterial>(null);
  const parallaxMatRef = useRef<THREE.ShaderMaterial>(null);

  const deepStarGeometry = useMemo(() => {
    const count = 3200;
    const rand = mulberry32(20260819);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    const gNormal = new THREE.Vector3(0.42, 0.81, -0.41).normalize();
    const gU = new THREE.Vector3(1, 0, 0).cross(gNormal).normalize();
    const gV = new THREE.Vector3().crossVectors(gNormal, gU).normalize();
    const dir = new THREE.Vector3();

    const palette = [
      new THREE.Color('#F4F1EA'),
      new THREE.Color('#DCE7FF'),
      new THREE.Color('#F8DFB4'),
      new THREE.Color('#BBD2FF'),
      new THREE.Color('#E8C38A'),
    ];

    for (let i = 0; i < count; i++) {
      const inBand = rand() < 0.42;
      if (inBand) {
        const phi = rand() * Math.PI * 2;
        const lat = (rand() + rand() + rand() - 1.5) * 0.24;
        const cosLat = Math.cos(lat);
        dir
          .set(0, 0, 0)
          .addScaledVector(gU, Math.cos(phi) * cosLat)
          .addScaledVector(gV, Math.sin(phi) * cosLat)
          .addScaledVector(gNormal, Math.sin(lat))
          .normalize();
      } else {
        const u = rand() * 2 - 1;
        const theta = rand() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        dir.set(s * Math.cos(theta), u, s * Math.sin(theta));
      }

      const radius = 290 + rand() * 190;
      positions[i * 3] = dir.x * radius;
      positions[i * 3 + 1] = dir.y * radius;
      positions[i * 3 + 2] = dir.z * radius;

      const c = palette[Math.floor(rand() * palette.length)];
      const brightness = 0.34 + Math.pow(rand(), 2.3) * 0.50;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;

      sizes[i] = 1.15 + Math.pow(rand(), 3.0) * 2.2;
      phases[i] = rand() * Math.PI * 2;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    return geom;
  }, []);

  // Near-to-midfield 3D parallax stars that stream backward (-X) in Camera 1
  const parallaxStarGeometry = useMemo(() => {
    const count = 950;
    const rand = mulberry32(49900230);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const parallax = new Float32Array(count);

    const palette = [
      new THREE.Color('#F4F1EA'),
      new THREE.Color('#D5E4FF'),
      new THREE.Color('#F6DFBA'),
      new THREE.Color('#BBD4FF'),
    ];

    for (let i = 0; i < count; i++) {
      const x = (rand() * 2 - 1) * 205;
      const y = (rand() * 2 - 1) * 140;
      const z = (rand() * 2 - 1) * 170;

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      const c = palette[Math.floor(rand() * palette.length)];
      // Strictly below Bloom threshold (1.15)
      const brightness = 0.40 + Math.pow(rand(), 2.0) * 0.48;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;

      sizes[i] = 1.1 + Math.pow(rand(), 2.5) * 1.9;
      // Subtle depth-dependent parallax multiplier so near/far field feels genuinely 3D
      parallax[i] = 1.6 + rand() * 1.6;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aParallax', new THREE.BufferAttribute(parallax, 1));
    return geom;
  }, []);

  const deepUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1 },
    }),
    [],
  );

  const parallaxUniforms = useMemo(
    () => ({
      uGalacticOffset: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1 },
      uVisibility: { value: 1 },
    }),
    [],
  );

  useFrame((state) => {
    const dpr = state.gl.getPixelRatio();
    if (deepMatRef.current) {
      deepMatRef.current.uniforms.uTime.value = state.clock.elapsedTime;
      deepMatRef.current.uniforms.uPixelRatio.value = dpr;
    }
    if (parallaxMatRef.current) {
      parallaxMatRef.current.uniforms.uGalacticOffset.value = visualOrbitRef.current.galacticOffset;
      parallaxMatRef.current.uniforms.uPixelRatio.value = dpr;
      parallaxMatRef.current.uniforms.uVisibility.value = cameraPreset === 1 ? 0.92 : 0.0;
    }
  });

  return (
    <group name="deep-space-starfield">
      <mesh renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[520, 48, 32]} />
        <shaderMaterial
          vertexShader={MILKY_WAY_VERTEX}
          fragmentShader={MILKY_WAY_FRAGMENT}
          side={THREE.BackSide}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <points geometry={deepStarGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={deepMatRef}
          vertexShader={STAR_VERTEX_SHADER}
          fragmentShader={STAR_FRAGMENT_SHADER}
          uniforms={deepUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </points>
      <points geometry={parallaxStarGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={parallaxMatRef}
          vertexShader={PARALLAX_STAR_VERTEX}
          fragmentShader={PARALLAX_STAR_FRAGMENT}
          uniforms={parallaxUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </points>
    </group>
  );
}
