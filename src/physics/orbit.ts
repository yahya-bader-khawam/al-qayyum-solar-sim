/**
 * Relativistic causal delay wavefront and Velocity Verlet heliocentric orbit integrator.
 * ZERO DOM or Three.js imports permitted anywhere in src/physics/.
 */

import { C_LIGHT, G, M_SUN, R_AU, SECONDS_PER_YEAR, V_ORBIT } from './constants';
import type { OrbitState, Vec2 } from './types';

// Maximum Verlet sub-step for bound heliocentric orbits (~3 days keeps circular energy exact)
const MAX_BOUND_VERLET_DT_S = 259200; // 3 days
const ORBITAL_PERIOD_CIRCULAR_S = (2 * Math.PI * R_AU) / V_ORBIT;

function norm2(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

/**
 * Computes instantaneous heliocentric gravitational acceleration vector (m/s^2).
 * Returns { x: 0, y: 0 } once the causal horizon reaches Earth (R_wave >= ||r||).
 */
export function computeGravitationalAcceleration(orbit: OrbitState): Vec2 {
  if (!orbit.isBound || orbit.causalHorizonReached) {
    return { x: 0, y: 0 };
  }
  const r2 = orbit.position.x * orbit.position.x + orbit.position.y * orbit.position.y;
  const r = Math.sqrt(r2);
  if (r <= 0) {
    return { x: 0, y: 0 };
  }
  const factor = -(G * M_SUN) / (r2 * r);
  return {
    x: factor * orbit.position.x,
    y: factor * orbit.position.y,
  };
}

/**
 * Creates the baseline bound circular heliocentric orbit at 1 AU.
 */
export function createInitialOrbitState(angleRad = 0): OrbitState {
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const position: Vec2 = {
    x: R_AU * cosA,
    y: R_AU * sinA,
  };
  const velocity: Vec2 = {
    x: -V_ORBIT * sinA,
    y: V_ORBIT * cosA,
  };
  return {
    position,
    velocity,
    distance: R_AU,
    speed: V_ORBIT,
    causalWaveRadius: 0,
    causalProgress: 0,
    causalHorizonReached: false,
    isBound: true,
    releasePosition: null,
    releaseTangent: null,
    angleRad,
    releaseAngleRad: null,
    tangentDriftAU: 0,
  };
}

/**
 * Re-binds an orbit cleanly onto the circular 1 AU orbit at the specified orbital angle.
 */
export function rebindOrbitState(angleRad: number): OrbitState {
  return createInitialOrbitState(angleRad);
}

/**
 * Advances a bound orbit via Velocity Verlet over dtSeconds (assumed bound throughout dt).
 */
function integrateBoundVerlet(pos: Vec2, vel: Vec2, dtSeconds: number): { pos: Vec2; vel: Vec2 } {
  if (dtSeconds <= 0) {
    return { pos: { ...pos }, vel: { ...vel } };
  }

  // For ultra-long bound steps (e.g. 100 Yr/s or 1,000 Yr/s when solar flux is active),
  // reduce exact full orbital periods modulo period to stay fast & lossless in 60fps browsers.
  let remaining = dtSeconds;
  let x = pos.x;
  let y = pos.y;
  let vx = vel.x;
  let vy = vel.y;

  if (remaining > 10 * SECONDS_PER_YEAR) {
    const fullOrbits = Math.floor(remaining / ORBITAL_PERIOD_CIRCULAR_S);
    remaining -= fullOrbits * ORBITAL_PERIOD_CIRCULAR_S;
  }

  const steps = Math.max(1, Math.ceil(remaining / MAX_BOUND_VERLET_DT_S));
  const h = remaining / steps;
  const mu = G * M_SUN;

  let r2 = x * x + y * y;
  let r3 = r2 * Math.sqrt(r2);
  let ax = -(mu * x) / r3;
  let ay = -(mu * y) / r3;

  for (let i = 0; i < steps; i++) {
    // Position update: r(t+h) = r(t) + v(t)*h + 0.5*a(t)*h^2
    const halfH2 = 0.5 * h * h;
    x += vx * h + ax * halfH2;
    y += vy * h + ay * halfH2;

    // Acceleration at new position: a(t+h)
    r2 = x * x + y * y;
    r3 = r2 * Math.sqrt(r2);
    const axNext = -(mu * x) / r3;
    const ayNext = -(mu * y) / r3;

    // Velocity update: v(t+h) = v(t) + 0.5*(a(t) + a(t+h))*h
    vx += 0.5 * (ax + axNext) * h;
    vy += 0.5 * (ay + ayNext) * h;

    ax = axNext;
    ay = ayNext;
  }

  return {
    pos: { x, y },
    vel: { x: vx, y: vy },
  };
}

/**
 * Transitions a bound orbit into unbound tangential motion at the exact causal horizon instant.
 */
export function snapOrbitToTangentialDrift(
  orbit: OrbitState,
  causalElapsedSeconds: number
): OrbitState {
  const speed = norm2(orbit.velocity);
  const releaseTangent: Vec2 =
    speed > 0
      ? { x: orbit.velocity.x / speed, y: orbit.velocity.y / speed }
      : { x: 0, y: 1 };
  const releasePosition: Vec2 = { x: orbit.position.x, y: orbit.position.y };
  const releaseAngleRad = Math.atan2(orbit.position.y, orbit.position.x);
  const causalWaveRadius = C_LIGHT * causalElapsedSeconds;

  return {
    ...orbit,
    causalWaveRadius,
    causalProgress: causalWaveRadius / R_AU,
    causalHorizonReached: true,
    isBound: false,
    releasePosition,
    releaseTangent,
    angleRad: releaseAngleRad,
    releaseAngleRad,
    tangentDriftAU: 0,
  };
}

/**
 * Advances OrbitState over a segment dtSeconds that does NOT cross the causal horizon boundary.
 * Event-splitting across the exact R_wave == ||r|| crossing is orchestrated by engine.ts.
 */
export function stepOrbitSegment(
  orbit: OrbitState,
  dtSeconds: number,
  zeroSolarActive: boolean,
  newCausalElapsedSeconds: number
): OrbitState {
  const causalWaveRadius = zeroSolarActive ? C_LIGHT * newCausalElapsedSeconds : 0;
  const causalProgress = zeroSolarActive ? causalWaveRadius / R_AU : 0;

  if (orbit.isBound && !orbit.causalHorizonReached) {
    const { pos, vel } = integrateBoundVerlet(orbit.position, orbit.velocity, dtSeconds);
    const distance = norm2(pos);
    const speed = norm2(vel);
    const angleRad = Math.atan2(pos.y, pos.x);
    return {
      ...orbit,
      position: pos,
      velocity: vel,
      distance,
      speed,
      causalWaveRadius,
      causalProgress,
      angleRad,
    };
  }

  // Unbound linear tangential drift (exact zero gravitational acceleration)
  const nextPos: Vec2 = {
    x: orbit.position.x + orbit.velocity.x * dtSeconds,
    y: orbit.position.y + orbit.velocity.y * dtSeconds,
  };
  const distance = norm2(nextPos);
  const speed = norm2(orbit.velocity);
  const angleRad = Math.atan2(nextPos.y, nextPos.x);
  const releasePos = orbit.releasePosition ?? orbit.position;
  const driftM = Math.hypot(nextPos.x - releasePos.x, nextPos.y - releasePos.y);

  return {
    ...orbit,
    position: nextPos,
    velocity: { ...orbit.velocity },
    distance,
    speed,
    causalWaveRadius,
    causalProgress,
    causalHorizonReached: true,
    isBound: false,
    angleRad,
    tangentDriftAU: driftM / R_AU,
  };
}

/**
 * Computes the exact remaining time (seconds) until the causal wavefront reaches ||r||.
 * Returns null if not currently approaching the causal horizon.
 */
export function timeToCausalHorizon(orbit: OrbitState, zeroSolarActive: boolean): number | null {
  if (!zeroSolarActive || orbit.causalHorizonReached || !orbit.isBound) {
    return null;
  }
  const remainingM = orbit.distance - orbit.causalWaveRadius;
  return Math.max(0, remainingM / C_LIGHT);
}
