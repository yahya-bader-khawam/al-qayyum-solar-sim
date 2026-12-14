import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { getSceneDelta } from './captureClock';
import * as THREE from 'three';
import type { CameraPreset, SimulationState } from '../physics/types';
import {
  EARTH_RADIUS,
  useEarthTextures,
  type VisualOrbitState,
} from './proceduralFallback';

export interface EarthMeshProps {
  stateRef: MutableRefObject<SimulationState>;
  visualOrbitRef: MutableRefObject<VisualOrbitState>;
  cameraPreset: CameraPreset;
  activeBeat?: string;
  isPlaying?: boolean;
}

interface ThermalHubSpec {
  name: string;
  latDeg: number;
  lonDeg: number;
  radius: number;
}

/**
 * 6 major continental industrial heat hubs floating just above the frozen crust (1.006 * R).
 * Scaled cleanly with EARTH_RADIUS = 0.90 so they look visually tiny embers trying to warm
 * a frozen world with ZERO sub-pixel flicker.
 */
const HUB_SCALE = EARTH_RADIUS / 1.65;
const THERMAL_HUBS: ThermalHubSpec[] = [
  { name: 'Western Europe', latDeg: 49, lonDeg: 8, radius: 0.175 * HUB_SCALE },
  { name: 'Middle East', latDeg: 27, lonDeg: 46, radius: 0.155 * HUB_SCALE },
  { name: 'Northern India', latDeg: 26, lonDeg: 78, radius: 0.185 * HUB_SCALE },
  { name: 'East Asia', latDeg: 33, lonDeg: 118, radius: 0.205 * HUB_SCALE },
  { name: 'Eastern North America', latDeg: 40, lonDeg: -78, radius: 0.19 * HUB_SCALE },
  { name: 'Southeast Brazil', latDeg: -23, lonDeg: -46, radius: 0.135 * HUB_SCALE },
];

/** Converts geographic (latDeg, lonDeg) to exact Three.js SphereGeometry local position. */
function latLonToSpherePos(latDeg: number, lonDeg: number, radius: number): THREE.Vector3 {
  const phi = ((lonDeg + 180) / 360) * Math.PI * 2;
  const theta = ((90 - latDeg) * Math.PI) / 180;
  const sinT = Math.sin(theta);
  return new THREE.Vector3(
    -radius * Math.cos(phi) * sinT,
    radius * Math.cos(theta),
    radius * Math.sin(phi) * sinT,
  );
}

const EARTH_SURFACE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vObjNormal;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vWorldTangent;
  varying vec3 vWorldBitangent;

  void main() {
    vUv = uv;
    vec3 objN = normalize(position);
    vObjNormal = objN;

    // Exact analytical tangent basis on SphereGeometry (zero polar seams)
    vec3 objT = vec3(objN.z, 0.0, -objN.x);
    float tLen = length(objT);
    objT = tLen > 0.0001 ? objT / tLen : vec3(1.0, 0.0, 0.0);
    vec3 objB = normalize(cross(objN, objT));

    mat3 worldMat = mat3(modelMatrix);
    vWorldNormal = normalize(worldMat * objN);
    vWorldTangent = normalize(worldMat * objT);
    vWorldBitangent = normalize(worldMat * objB);

    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EARTH_SURFACE_FRAGMENT = /* glsl */ `
  uniform sampler2D uDayMap;
  uniform sampler2D uNightMap;
  uniform sampler2D uNormalMap;
  uniform sampler2D uBumpMap;
  uniform sampler2D uSpecularMap;
  uniform sampler2D uCloudMap;

  uniform vec3 uSunDir;
  uniform float uSolarIntensity;
  uniform float uIceCoverage;
  uniform float uSurfaceTempC;
  uniform float uCityLights;
  uniform float uHumanPowerGlow;
  uniform float uCloudOffset;
  uniform float uCloudOpacity;
  uniform float uAtmospherePressure;

  varying vec2 vUv;
  varying vec3 vObjNormal;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vWorldTangent;
  varying vec3 vWorldBitangent;

  float hash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash2(i);
    float b = hash2(i + vec2(1.0, 0.0));
    float c = hash2(i + vec2(0.0, 1.0));
    float d = hash2(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = p * 2.07 + vec2(17.3, 9.1);
      a *= 0.5;
    }
    return v;
  }

  // Ridged fracture pattern for realistic polar/cryogenic sea ice
  float iceFracture(vec2 uv) {
    vec2 p = vec2(uv.x * 34.0, uv.y * 17.0);
    float n1 = abs(noise2(p) * 2.0 - 1.0);
    float n2 = abs(noise2(p * 2.1 + vec2(4.7, 8.2)) * 2.0 - 1.0);
    float lead1 = 1.0 - smoothstep(0.03, 0.16, n1);
    float lead2 = 1.0 - smoothstep(0.025, 0.13, n2);
    return clamp(lead1 * 0.68 + lead2 * 0.40, 0.0, 1.0);
  }

  // 5-tap mip-biased blur of Black Marble to eliminate ALL 1px sub-pixel crawling/shimmer
  vec3 sampleBlurredNight(vec2 uv, float spread, float lodBias) {
    vec3 c0 = texture2D(uNightMap, uv, lodBias).rgb;
    vec3 c1 = texture2D(uNightMap, vec2(fract(uv.x + spread), uv.y), lodBias).rgb;
    vec3 c2 = texture2D(uNightMap, vec2(fract(uv.x - spread), uv.y), lodBias).rgb;
    vec3 c3 = texture2D(uNightMap, vec2(uv.x, clamp(uv.y + spread * 2.0, 0.0, 1.0)), lodBias).rgb;
    vec3 c4 = texture2D(uNightMap, vec2(uv.x, clamp(uv.y - spread * 2.0, 0.0, 1.0)), lodBias).rgb;
    return (c0 * 0.36 + (c1 + c2 + c3 + c4) * 0.16);
  }

  void main() {
    vec3 N_geom = normalize(vWorldNormal);
    vec3 T = normalize(vWorldTangent);
    vec3 B = normalize(vWorldBitangent);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);

    float noSunFactor = 1.0 - smoothstep(0.0, 0.08, uSolarIntensity);

    // Sample local NASA maps (soft mip bias on normal/bump during zero-solar to kill sub-pixel sparkle)
    vec3 dayColor = texture2D(uDayMap, vUv).rgb;
    float normBias = mix(0.25, 1.35, noSunFactor);
    vec3 normalSample = texture2D(uNormalMap, vUv, normBias).rgb * 2.0 - 1.0;
    float elevation = texture2D(uBumpMap, vUv, normBias * 0.8).r;
    float oceanMask = texture2D(uSpecularMap, vUv, 0.5).r;

    // Cloud shadow projection offset slightly away from solar direction
    vec2 cloudUv = vec2(fract(vUv.x + uCloudOffset + 0.0028), clamp(vUv.y + 0.0014, 0.0, 1.0));
    float cloudShadowSample = texture2D(uCloudMap, cloudUv, 0.5).r;

    // Perturb surface normal with NASA topography normal map (smooth relief under ice, zero sparkle)
    float normalStrength = mix(1.25, 1.75, uIceCoverage);
    vec3 nLocal = normalize(vec3(normalSample.xy * normalStrength, max(normalSample.z, 0.30)));
    vec3 N = normalize(T * nLocal.x + B * nLocal.y + N_geom * nLocal.z);

    // Relief-preserving dynamic pole-to-equator ice sweep
    float absLat = abs(vObjNormal.y);
    float organicNoise = fbm2(vec2(vUv.x * 16.0, vUv.y * 8.0));
    float iceFront = mix(0.985, -0.10, pow(clamp(uIceCoverage, 0.0, 1.0), 0.86));
    float elevBias = elevation * 0.20 * (1.0 - oceanMask);
    float latMetric = absLat + (organicNoise - 0.5) * 0.14 + elevBias;
    float iceMask = smoothstep(iceFront - 0.055, iceFront + 0.055, latMetric);
    iceMask = mix(iceMask, 1.0, smoothstep(0.96, 0.998, uIceCoverage));
    iceMask *= smoothstep(0.008, 0.045, uIceCoverage);

    // Fractured sea-ice & topographic continental glacier albedo (NEVER flat white!)
    float fractures = iceFracture(vUv);
    float ridgeShade = clamp(0.56 + normalSample.x * 0.62 - normalSample.y * 0.44, 0.30, 1.18);

    vec3 landGlacier = mix(
      vec3(0.34, 0.42, 0.52),
      vec3(0.79, 0.86, 0.93),
      clamp(0.40 + elevation * 0.58 + organicNoise * 0.20, 0.0, 1.0)
    ) * ridgeShade;

    vec3 seaIceBase = mix(
      vec3(0.47, 0.60, 0.74),
      vec3(0.75, 0.84, 0.92),
      organicNoise
    );
    vec3 seaIce = mix(seaIceBase, vec3(0.18, 0.28, 0.40), fractures * 0.66);

    float cryoFactor = smoothstep(-90.0, -210.0, uSurfaceTempC);
    vec3 iceAlbedo = mix(landGlacier, seaIce, oceanMask);
    iceAlbedo = mix(iceAlbedo, iceAlbedo * vec3(0.78, 0.87, 1.0), cryoFactor * 0.42);

    vec3 surfaceAlbedo = mix(dayColor, iceAlbedo, iceMask);

    // Perceptually crisp 100% -> 92% solar dimming attenuation + subtle cooling shift
    // At 1.00 -> vibrant warm daylight (1.00); at 0.92 -> visibly dimmer & cooler (~0.79)
    float perceptualSolar = mix(
      uSolarIntensity,
      pow(clamp(uSolarIntensity, 0.0, 1.0), 2.85),
      smoothstep(0.84, 0.95, uSolarIntensity)
    );
    float dimShift = smoothstep(0.995, 0.915, uSolarIntensity) * smoothstep(0.45, 0.85, uSolarIntensity);
    vec3 solarTint = mix(vec3(1.03, 1.00, 0.95), vec3(0.85, 0.91, 1.02), dimShift);

    // Solar diffuse lighting with realistic terminator
    float ndotlGeom = dot(N_geom, L);
    float ndotlSurf = dot(N, L);
    float dayMask = smoothstep(-0.08, 0.14, ndotlGeom);
    float diffuse = max(ndotlSurf, 0.0) * smoothstep(-0.10, 0.06, ndotlGeom);

    float cloudShadow = 1.0 - cloudShadowSample * uCloudOpacity * 0.44 * dayMask;

    // Ocean specular glint (suppressed wherever sea ice freezes over water)
    vec3 H = normalize(L + V);
    float specPower = mix(48.0, 18.0, iceMask);
    float oceanSpec = pow(max(dot(N, H), 0.0), specPower) * oceanMask * (1.0 - iceMask * 0.88);
    float iceGlint = pow(max(dot(N, H), 0.0), 14.0) * iceMask * 0.10;
    vec3 specularColor = (vec3(1.0, 0.94, 0.82) * oceanSpec * 0.58 + vec3(0.82, 0.90, 1.0) * iceGlint) * dayMask * cloudShadow;

    // Warm atmospheric dusk scatter along the terminator (scales with pressure)
    float terminatorBand = exp(-pow((ndotlGeom - 0.01) / 0.095, 2.0));
    vec3 duskColor = vec3(0.91, 0.48, 0.22) * terminatorBand * 0.22 * uAtmospherePressure * perceptualSolar;

    float fresnelRim = pow(max(1.0 - clamp(dot(N_geom, V), 0.0, 1.0), 0.0001), 2.6);
    vec3 sunlitFill = surfaceAlbedo * (0.045 * uAtmospherePressure) * dayMask * perceptualSolar;

    // Silky, sparkle-free cool starlight grazing relief in zero-solar cryogenic vacuum
    // (broad diffuse raking angle, zero high-frequency specular hot pixels, zero Rayleigh halo)
    vec3 viewSide = normalize(cross(vec3(0.0, 1.0, 0.0), V));
    vec3 starlightDir = normalize(viewSide * 0.72 + vec3(0.0, 0.48, 0.0) + V * 0.34);
    float starDiffuse = max(dot(N, starlightDir), 0.0);
    float starRelief = 0.24 + 0.76 * pow(starDiffuse, 0.90);
    float coastlineAccent = (1.0 - oceanMask) * (0.24 + 0.76 * elevation);
    vec3 cryoTint = vec3(0.55, 0.72, 0.94);
    vec3 cryoStarlight = (
      surfaceAlbedo * cryoTint * (0.20 * starRelief + 0.08 * coastlineAccent) +
      vec3(0.58, 0.76, 0.96) * (fresnelRim * 0.11)
    ) * noSunFactor;

    vec3 sunLit = (surfaceAlbedo * solarTint * diffuse * 1.18 * cloudShadow + specularColor) * perceptualSolar + duskColor + sunlitFill;

    // Softened mip-biased night-side city lights (eliminates 1px pixel crawl on rotation)
    vec3 softNight = sampleBlurredNight(vUv, 0.0008, 1.15);
    vec3 cleanNight = max(softNight - vec3(0.016), vec3(0.0));

    // Smooth temperature dimming (-15 C -> -55 C), ZERO flicker
    float regionalBias = noise2(vec2(vUv.x * 10.0, vUv.y * 5.0));
    float regionOffTemp = -22.0 - (1.0 - absLat) * 20.0 - regionalBias * 14.0;
    float regionSurvival = smoothstep(regionOffTemp - 14.0, regionOffTemp + 14.0, uSurfaceTempC);

    float darknessMask = mix(1.0, smoothstep(0.06, -0.14, ndotlGeom), clamp(uSolarIntensity * 2.2, 0.0, 1.0));
    float cityVisible = darknessMask * uCityLights * regionSurvival;

    // Capped strictly <= 1.06 linear so rotating city lights NEVER cross Bloom threshold (1.15)
    vec3 cityTint = vec3(1.0, 0.72, 0.34);
    vec3 cityEmission = min(cleanNight * cityTint * (2.15 * cityVisible), vec3(1.06));

    // Beat 3 (20 TW Human Capacity): broad, velvety, rock-steady continental thermal heat-island blooms
    // Uses heavy mip bias (2.6) + 5-tap UV blur so ZERO 1px specks crawl or strobe!
    vec3 thermalNightA = sampleBlurredNight(vUv, 0.0022, 2.4);
    vec3 thermalNightB = sampleBlurredNight(vUv, 0.0046, 3.2);
    vec3 thermalBlend = max(thermalNightA * 0.65 + thermalNightB * 0.35 - vec3(0.012), vec3(0.0));
    float thermalLuma = dot(thermalBlend, vec3(0.299, 0.587, 0.114));
    float heatIsland = smoothstep(0.018, 0.24, thermalLuma) * (1.0 - oceanMask * 0.85);
    float heatCore = smoothstep(0.10, 0.36, thermalLuma) * (1.0 - oceanMask * 0.90);

    // Rich ember-amber (#E89B3C / #FF9436), strictly capped <= 1.05 linear (ZERO Bloom strobe!)
    vec3 outerAmber = vec3(0.92, 0.36, 0.06);
    vec3 innerEmber = vec3(1.04, 0.60, 0.16);
    vec3 thermalColor = mix(outerAmber, innerEmber, heatCore);
    vec3 humanEmission = min(
      thermalColor * (heatIsland * 0.85 + heatCore * 0.65) * uHumanPowerGlow * darknessMask,
      vec3(1.05)
    );

    // Subtle Fresnel azure limb tint on sunlit side from atmosphere
    vec3 atmoLimb = vec3(0.24, 0.54, 0.96) * fresnelRim * smoothstep(-0.12, 0.25, ndotlGeom) * 0.34 * uAtmospherePressure * perceptualSolar;

    vec3 finalColor = sunLit + cryoStarlight + cityEmission + humanEmission + atmoLimb;
    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

const THERMAL_BEACON_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const THERMAL_BEACON_FRAGMENT = /* glsl */ `
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    if (uIntensity <= 0.004) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Smooth radial thermal halo: warm ember center fading organically into frozen crust
    float halo = exp(-r * r * 4.4) * smoothstep(1.0, 0.35, r);
    float core = exp(-r * r * 18.0);
    // Subtle crisp concentric thermal isotherm ring
    float ring = exp(-pow((r - 0.58) / 0.065, 2.0)) * 0.22;

    vec3 emberOuter = vec3(0.91, 0.44, 0.10); // #E89B3C warm ember
    vec3 emberCore = vec3(1.02, 0.64, 0.20);  // #FF9436 capped <= 1.05 (zero Bloom strobe)
    vec3 col = mix(emberOuter, emberCore, core);

    float alpha = clamp((halo * 0.62 + core * 0.55 + ring) * uIntensity, 0.0, 0.88);
    gl_FragColor = vec4(min(col, vec3(1.04)), alpha);
  }
`;

const CLOUD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CLOUD_FRAGMENT = /* glsl */ `
  uniform sampler2D uCloudMap;
  uniform vec3 uSunDir;
  uniform float uSolarIntensity;
  uniform float uCloudOpacity;
  uniform float uAtmospherePressure;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    float density = texture2D(uCloudMap, vUv, 0.4).r;
    if (density < 0.04 || uCloudOpacity < 0.005) discard;

    vec3 N = normalize(vWorldNormal);
    vec3 L = normalize(uSunDir);
    float ndotl = dot(N, L);

    float perceptualSolar = mix(
      uSolarIntensity,
      pow(clamp(uSolarIntensity, 0.0, 1.0), 2.85),
      smoothstep(0.84, 0.95, uSolarIntensity)
    );

    float lit = smoothstep(-0.12, 0.24, ndotl);
    float dusk = exp(-pow((ndotl - 0.02) / 0.10, 2.0)) * uAtmospherePressure;

    vec3 dayCloud = vec3(0.95, 0.96, 0.98) * (0.28 + 0.82 * lit) * perceptualSolar;
    vec3 duskTint = vec3(0.95, 0.56, 0.28) * dusk * 0.35 * perceptualSolar;
    vec3 nightWisp = vec3(0.06, 0.08, 0.12) * (1.0 - uSolarIntensity * 0.75);

    vec3 color = dayCloud + duskTint + nightWisp;
    float alpha = smoothstep(0.05, 0.85, density) * uCloudOpacity * (0.35 + 0.65 * max(lit * perceptualSolar, 0.28));

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.92));
  }
`;

const RAYLEIGH_VERTEX = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const RAYLEIGH_FRAGMENT = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uSolarIntensity;
  uniform float uAtmospherePressure;
  uniform float uWideRimBoost;

  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    if (uAtmospherePressure < 0.003 || uSolarIntensity < 0.003) discard;

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float ndotv = max(dot(-N, V), 0.0);
    float rim = pow(clamp(1.0 - ndotv, 0.0, 1.0), 3.1);
    float softEdge = smoothstep(0.0, 0.42, ndotv);
    float halo = rim * softEdge * (2.4 + uWideRimBoost * 1.15);

    float ndotl = dot(N, L);
    float dayWeight = smoothstep(-0.22, 0.38, ndotl);
    float terminator = exp(-pow((ndotl + 0.02) / 0.19, 2.0));

    vec3 rayleighBlue = vec3(0.24, 0.58, 1.0);
    vec3 zenithCyan = vec3(0.48, 0.78, 1.0);
    vec3 duskAmber = vec3(0.95, 0.56, 0.24);

    vec3 scatterCol = mix(rayleighBlue, zenithCyan, pow(clamp(1.0 - ndotv, 0.0001, 1.0), 2.0));
    scatterCol = mix(scatterCol, duskAmber, terminator * 0.65);

    float perceptualSolar = mix(
      uSolarIntensity,
      pow(clamp(uSolarIntensity, 0.0, 1.0), 2.4),
      smoothstep(0.84, 0.95, uSolarIntensity)
    );
    float pressureScale = pow(clamp(uAtmospherePressure, 0.0, 1.0), 0.72);
    float intensity = halo * (dayWeight * 0.92 + terminator * 0.55) * pressureScale * perceptualSolar;

    gl_FragColor = vec4(scatterCol * (0.98 * intensity), clamp(intensity, 0.0, 0.95));
  }
`;

export function EarthMesh({
  stateRef,
  visualOrbitRef,
  cameraPreset,
  activeBeat,
  isPlaying = true,
}: EarthMeshProps) {
  const textures = useEarthTextures();

  const rootGroupRef = useRef<THREE.Group>(null);
  const spinGroupRef = useRef<THREE.Group>(null);
  const cloudMeshRef = useRef<THREE.Mesh>(null);
  const earthMatRef = useRef<THREE.ShaderMaterial>(null);
  const cloudMatRef = useRef<THREE.ShaderMaterial>(null);
  const rayleighMatRef = useRef<THREE.ShaderMaterial>(null);

  const cloudOffsetRef = useRef<number>(0);
  // Smooth 1.4s ramp for Beat 3 human 20 TW thermal heat islands
  const humanFadeRef = useRef<number>(0);
  const prevBeatRef = useRef<string | undefined>(activeBeat);

  // Precompute tangent-aligned transforms for the 6 continental thermal heat beacons at 1.006 * R
  const thermalBeaconTransforms = useMemo(() => {
    const zAxis = new THREE.Vector3(0, 0, 1);
    return THERMAL_HUBS.map((hub) => {
      const pos = latLonToSpherePos(hub.latDeg, hub.lonDeg, EARTH_RADIUS * 1.006);
      const normal = pos.clone().normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(zAxis, normal);
      return {
        ...hub,
        position: [pos.x, pos.y, pos.z] as [number, number, number],
        quaternion: quat,
      };
    });
  }, []);

  const earthUniforms = useMemo(
    () => ({
      uDayMap: { value: textures.dayMap },
      uNightMap: { value: textures.nightMap },
      uNormalMap: { value: textures.normalMap },
      uBumpMap: { value: textures.bumpMap },
      uSpecularMap: { value: textures.specularMap },
      uCloudMap: { value: textures.cloudsMap },
      uSunDir: { value: new THREE.Vector3(-1, 0, 0) },
      uSolarIntensity: { value: 1.0 },
      uIceCoverage: { value: 0.0 },
      uSurfaceTempC: { value: 15.0 },
      uCityLights: { value: 1.0 },
      uHumanPowerGlow: { value: 0.0 },
      uCloudOffset: { value: 0.0 },
      uCloudOpacity: { value: 0.85 },
      uAtmospherePressure: { value: 1.0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const cloudUniforms = useMemo(
    () => ({
      uCloudMap: { value: textures.cloudsMap },
      uSunDir: { value: new THREE.Vector3(-1, 0, 0) },
      uSolarIntensity: { value: 1.0 },
      uCloudOpacity: { value: 0.85 },
      uAtmospherePressure: { value: 1.0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const rayleighUniforms = useMemo(
    () => ({
      uSunDir: { value: new THREE.Vector3(-1, 0, 0) },
      uSolarIntensity: { value: 1.0 },
      uAtmospherePressure: { value: 1.0 },
      uWideRimBoost: { value: 0.0 },
    }),
    [],
  );

  const beaconMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: THERMAL_BEACON_VERTEX,
        fragmentShader: THERMAL_BEACON_FRAGMENT,
        uniforms: {
          uIntensity: { value: 0.0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      beaconMaterial.dispose();
    };
  }, [beaconMaterial]);

  useFrame((_, delta) => {
    const dt = getSceneDelta(delta);
    const sim = stateRef.current;
    const vOrbit = visualOrbitRef.current;

    // 1. Place Earth at its decoupled, flicker-free visual 3D world position
    if (rootGroupRef.current) {
      rootGroupRef.current.position.copy(vOrbit.earthPos);
    }

    // Frame Europe / Middle East / India / East Asia cleanly toward Camera 2 upon entering Beat 3
    if (activeBeat !== prevBeatRef.current) {
      prevBeatRef.current = activeBeat;
      if (activeBeat === 'human_capacity' && spinGroupRef.current) {
        spinGroupRef.current.rotation.y = -3.32;
      }
    }

    // 2. Ultra-smooth axial spin (~0.025 rad/s in Beat 3 for zero pixel crawl, 0.042 rad/s elsewhere)
    const baseSpinRate = activeBeat === 'human_capacity' ? 0.025 : 0.042;
    const spinStep = isPlaying ? dt : dt * 0.12;
    if (spinGroupRef.current) {
      spinGroupRef.current.rotation.y += spinStep * baseSpinRate;
    }
    if (cloudMeshRef.current) {
      const diffRot = spinStep * 0.010;
      cloudMeshRef.current.rotation.y += diffRot;
      cloudOffsetRef.current = (cloudOffsetRef.current - diffRot / (Math.PI * 2)) % 1;
    }

    // 3. Derive physical shader uniforms from SimulationState
    const solarIntensity = Math.max(0, Math.min(1, sim.climate.effectiveSolarFraction));
    const iceCoverage = Math.max(0, Math.min(1, sim.climate.iceCoverage));
    const tempC = sim.climate.surfaceTempC;
    const pressureAtm = Math.max(0, Math.min(1, sim.atmosphere.pressureAtm));

    const thermalCloudSurvival = THREE.MathUtils.smoothstep(tempC, -135, -15);
    const pressureCloudSurvival = THREE.MathUtils.smoothstep(pressureAtm, 0.02, 0.45);
    const cloudOpacity = 0.86 * thermalCloudSurvival * pressureCloudSurvival;

    // Smooth 1.4s fade-in when humanPowerMultiplier >= 1 turns ON in Beat 3 / freeze-out
    const mult = sim.config.humanPowerMultiplier;
    const coldOrDark =
      solarIntensity < 0.25 || tempC < -25 || sim.config.activeScenario === 'human_capacity';
    const targetFade = mult > 0 && coldOrDark ? 1 : 0;
    const fadeSpeed = dt / 1.4;
    if (humanFadeRef.current < targetFade) {
      humanFadeRef.current = Math.min(targetFade, humanFadeRef.current + fadeSpeed);
    } else if (humanFadeRef.current > targetFade) {
      humanFadeRef.current = Math.max(targetFade, humanFadeRef.current - fadeSpeed * 1.4);
    }

    const easedFade =
      humanFadeRef.current * humanFadeRef.current * (3 - 2 * humanFadeRef.current);
    const multScale = mult > 0 ? 1.0 + 0.30 * Math.log10(Math.max(1, mult)) : 0;
    const humanGlow = easedFade * multScale;

    // 4. Update shaders
    if (earthMatRef.current) {
      const u = earthMatRef.current.uniforms;
      u.uDayMap.value = textures.dayMap;
      u.uNightMap.value = textures.nightMap;
      u.uNormalMap.value = textures.normalMap;
      u.uBumpMap.value = textures.bumpMap;
      u.uSpecularMap.value = textures.specularMap;
      u.uCloudMap.value = textures.cloudsMap;
      (u.uSunDir.value as THREE.Vector3).copy(vOrbit.sunDir);
      u.uSolarIntensity.value = solarIntensity;
      u.uIceCoverage.value = iceCoverage;
      u.uSurfaceTempC.value = tempC;
      u.uCityLights.value = 1.0;
      u.uHumanPowerGlow.value = humanGlow;
      u.uCloudOffset.value = cloudOffsetRef.current;
      u.uCloudOpacity.value = cloudOpacity;
      u.uAtmospherePressure.value = pressureAtm;
    }

    beaconMaterial.uniforms.uIntensity.value = Math.min(1.15, humanGlow * 0.92);

    if (cloudMatRef.current) {
      const u = cloudMatRef.current.uniforms;
      u.uCloudMap.value = textures.cloudsMap;
      (u.uSunDir.value as THREE.Vector3).copy(vOrbit.sunDir);
      u.uSolarIntensity.value = solarIntensity;
      u.uCloudOpacity.value = cloudOpacity;
      u.uAtmospherePressure.value = pressureAtm;
    }

    if (rayleighMatRef.current) {
      const u = rayleighMatRef.current.uniforms;
      (u.uSunDir.value as THREE.Vector3).copy(vOrbit.sunDir);
      u.uSolarIntensity.value = solarIntensity;
      u.uAtmospherePressure.value = pressureAtm;
      // Give the jewel-like 0.90-radius Earth a crisp cobalt halo in wide Camera 1
      u.uWideRimBoost.value = cameraPreset === 1 ? 1.0 : 0.0;
    }
  });

  const axialTiltRad = (23.44 * Math.PI) / 180;

  return (
    <group ref={rootGroupRef} name="earth-system">
      {/* Axial obliquity tilt group */}
      <group rotation={[0, 0, -axialTiltRad]}>
        {/* Rotating planetary body — initial longitude frames Europe/Arabia/India/Africa cleanly */}
        <group ref={spinGroupRef} rotation={[0, -3.32, 0]}>
          {/* Layer 1: Main 4K NASA Surface Sphere */}
          <mesh name="earth-surface">
            <sphereGeometry args={[EARTH_RADIUS, 128, 96]} />
            <shaderMaterial
              ref={earthMatRef}
              vertexShader={EARTH_SURFACE_VERTEX}
              fragmentShader={EARTH_SURFACE_FRAGMENT}
              uniforms={earthUniforms}
              toneMapped={false}
            />
          </mesh>

          {/* Layer 1B: 6 Continental Ember-Amber Thermal Heat Beacons (1.006 * R, Beat 3 20 TW) */}
          <group name="human-thermal-beacons">
            {thermalBeaconTransforms.map((hub) => (
              <mesh
                key={hub.name}
                position={hub.position}
                quaternion={hub.quaternion}
                material={beaconMaterial}
                renderOrder={2}
              >
                <planeGeometry args={[hub.radius * 2, hub.radius * 2]} />
              </mesh>
            ))}
          </group>

          {/* Layer 2: Independent 3D Cloud Sphere (1.008 * R) */}
          <mesh ref={cloudMeshRef} name="earth-clouds" renderOrder={3}>
            <sphereGeometry args={[EARTH_RADIUS * 1.008, 96, 64]} />
            <shaderMaterial
              ref={cloudMatRef}
              vertexShader={CLOUD_VERTEX}
              fragmentShader={CLOUD_FRAGMENT}
              uniforms={cloudUniforms}
              transparent
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        {/* Layer 3: Custom GLSL Rayleigh Scattering Atmosphere (1.046 * R) */}
        <mesh name="earth-rayleigh-atmosphere" renderOrder={4}>
          <sphereGeometry args={[EARTH_RADIUS * 1.046, 96, 64]} />
          <shaderMaterial
            ref={rayleighMatRef}
            vertexShader={RAYLEIGH_VERTEX}
            fragmentShader={RAYLEIGH_FRAGMENT}
            uniforms={rayleighUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.BackSide}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}
