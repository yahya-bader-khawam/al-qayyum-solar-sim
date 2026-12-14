/**
 * Master physics simulation engine for Al-Qayyum // Solar Sustenance Simulator.
 * Orchestrates relativistic causal horizon event-splitting, Velocity Verlet orbit integration,
 * adaptive RK4 radiative/Stefan climate evolution, and Clausius-Clapeyron atmospheric collapse.
 *
 * ZERO DOM or Three.js imports permitted anywhere in src/physics/.
 */

import { computeAtmosphereState } from './atmosphere';
import {
  buildClimateState,
  createInitialClimateState,
  stepAlQayyumRestoration,
  stepClimate,
} from './climate';
import {
  CAUSAL_DELAY_S,
  C_LIGHT,
  P_GEO_WM2,
  R_AU,
  SECONDS_PER_DAY,
  SECONDS_PER_YEAR,
  SIGMA,
  T_FREEZE_K,
  V_ORBIT,
} from './constants';
import {
  createInitialOrbitState,
  rebindOrbitState,
  snapOrbitToTangentialDrift,
  stepOrbitSegment,
  timeToCausalHorizon,
} from './orbit';
import type {
  ClimateState,
  OrbitState,
  ScenarioId,
  SimulationConfig,
  SimulationState,
  TelemetrySample,
} from './types';

/**
 * Named narrative beats matching the YouTube production script (script.md).
 */
export type ScriptBeatId =
  | 'hook_wave'
  | 'freeze_out'
  | 'human_capacity'
  | 'precision_margin'
  | 'al_qayyum';

export const MAX_HISTORY_SAMPLES = 240;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function smoothstep01(u: number): number {
  const c = clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function makeSample(
  elapsedSeconds: number,
  climate: ClimateState,
  pressureAtm: number
): TelemetrySample {
  return {
    timeSeconds: elapsedSeconds,
    surfaceTempC: climate.surfaceTempC,
    surfaceTempK: climate.surfaceTempK,
    pressureAtm,
    iceCoverage: climate.iceCoverage,
  };
}

function appendHistory(
  history: TelemetrySample[],
  sample: TelemetrySample
): TelemetrySample[] {
  const last = history[history.length - 1];
  if (last && last.timeSeconds === sample.timeSeconds) {
    return history;
  }
  const next = history.length >= MAX_HISTORY_SAMPLES
    ? history.slice(history.length - MAX_HISTORY_SAMPLES + 1)
    : history.slice();
  next.push(sample);
  return next;
}

/**
 * Creates the clean baseline Earth simulation state (+15.0 °C, 1.00 atm, bound 1 AU orbit).
 */
export function createInitialState(): SimulationState {
  const config: SimulationConfig = {
    solarOutput: 1.0,
    zeroSolarActive: false,
    causalEventTime: 0,
    humanPowerMultiplier: 0,
    activeScenario: 'baseline',
  };
  const orbit = createInitialOrbitState(0);
  const climate = createInitialClimateState();
  const atmosphere = computeAtmosphereState(climate.surfaceTempK);
  const initialSample = makeSample(0, climate, atmosphere.pressureAtm);

  return {
    elapsedSeconds: 0,
    causalElapsedSeconds: 0,
    config,
    orbit,
    climate,
    atmosphere,
    history: [initialSample],
  };
}

/**
 * Creates a physically self-consistent deep cryogenic zero-solar state (post-horizon, -237.45 °C)
 * used when entering Test 2 (human_capacity) or Beat 7 (quiet_mirror) directly.
 */
function createCryogenicFrozenState(
  humanPowerMultiplier: number,
  activeScenario: ScenarioId
): SimulationState {
  const elapsedSeconds = 1000 * SECONDS_PER_YEAR;
  const causalElapsedSeconds = elapsedSeconds;
  const driftTimeS = Math.max(0, causalElapsedSeconds - CAUSAL_DELAY_S);
  const yPos = V_ORBIT * driftTimeS;
  const position = { x: R_AU, y: yPos };
  const velocity = { x: 0, y: V_ORBIT };
  const distance = Math.hypot(position.x, position.y);
  const causalWaveRadius = C_LIGHT * causalElapsedSeconds;

  const orbit: OrbitState = {
    position,
    velocity,
    distance,
    speed: V_ORBIT,
    causalWaveRadius,
    causalProgress: causalWaveRadius / R_AU,
    causalHorizonReached: true,
    isBound: false,
    releasePosition: { x: R_AU, y: 0 },
    releaseTangent: { x: 0, y: 1 },
    angleRad: Math.atan2(position.y, position.x),
    releaseAngleRad: 0,
    tangentDriftAU: yPos / R_AU,
  };

  // Exact cryogenic baseline equilibrium temperature: (P_GEO / SIGMA)^(1/4) = 35.704 K (-237.45 °C)
  const tCryoK = Math.pow(P_GEO_WM2 / SIGMA, 0.25);
  const climate = buildClimateState(tCryoK, T_FREEZE_K, 4.65, 0.0, humanPowerMultiplier);
  const atmosphere = computeAtmosphereState(climate.surfaceTempK);

  const config: SimulationConfig = {
    solarOutput: 0.0,
    zeroSolarActive: true,
    causalEventTime: 0,
    humanPowerMultiplier,
    activeScenario,
  };

  return {
    elapsedSeconds,
    causalElapsedSeconds,
    config,
    orbit,
    climate,
    atmosphere,
    history: [makeSample(elapsedSeconds, climate, atmosphere.pressureAtm)],
  };
}

/**
 * Steps the full coupled astrophysical & climate simulation forward by dtSeconds.
 * Handles exact event-splitting across the 499.0 s relativistic causal horizon so
 * t = 498 s is strictly bound and t = 500 s is strictly unbound even with coarse dt.
 */
export function stepSimulation(
  state: SimulationState,
  dtSeconds: number
): SimulationState {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) {
    return state;
  }

  const { config } = state;
  let elapsedSeconds = state.elapsedSeconds;
  let causalElapsedSeconds = state.causalElapsedSeconds;
  let orbit = state.orbit;
  let climate = state.climate;

  // Al-Qayyum restoration mode: smooth thaw and ice melt back to 288.15 K baseline
  if (
    config.activeScenario === 'al_qayyum' &&
    !config.zeroSolarActive &&
    config.solarOutput >= 0.999
  ) {
    elapsedSeconds += dtSeconds;
    orbit = stepOrbitSegment(orbit, dtSeconds, false, 0);
    climate = stepAlQayyumRestoration(climate, dtSeconds, config.humanPowerMultiplier);
    const atmosphere = computeAtmosphereState(climate.surfaceTempK);
    const history = appendHistory(
      state.history,
      makeSample(elapsedSeconds, climate, atmosphere.pressureAtm)
    );
    return {
      elapsedSeconds,
      causalElapsedSeconds: 0,
      config,
      orbit,
      climate,
      atmosphere,
      history,
    };
  }

  // Relativistic causal wavefront event-splitting while approaching R_wave == ||r||
  const dtToHorizon = timeToCausalHorizon(orbit, config.zeroSolarActive);

  if (dtToHorizon !== null && dtSeconds >= dtToHorizon) {
    // Segment 1: integrate up to the exact causal horizon crossing (still bound + lit)
    let dtUsed = 0;
    const preSolar = climate.effectiveSolarFraction;

    if (dtToHorizon > 0) {
      elapsedSeconds += dtToHorizon;
      causalElapsedSeconds += dtToHorizon;
      orbit = stepOrbitSegment(orbit, dtToHorizon, true, causalElapsedSeconds);
      climate = stepClimate(climate, dtToHorizon, preSolar, config.humanPowerMultiplier);
      dtUsed += dtToHorizon;
    }

    // Fine correction in case orbital radius shifted by a few meters during dtToHorizon
    const remainingPre = timeToCausalHorizon(orbit, true);
    if (remainingPre !== null && remainingPre > 0 && dtUsed + remainingPre <= dtSeconds) {
      elapsedSeconds += remainingPre;
      causalElapsedSeconds += remainingPre;
      orbit = stepOrbitSegment(orbit, remainingPre, true, causalElapsedSeconds);
      climate = stepClimate(climate, remainingPre, preSolar, config.humanPowerMultiplier);
      dtUsed += remainingPre;
    }

    // Exact horizon crossing: snap orbit to linear tangent & drop local solar flux to 0
    orbit = snapOrbitToTangentialDrift(orbit, causalElapsedSeconds);

    // Segment 2: integrate remainder in unbound inertial drift + zero local solar flux
    const dtAfter = Math.max(0, dtSeconds - dtUsed);
    if (dtAfter > 0) {
      elapsedSeconds += dtAfter;
      causalElapsedSeconds += dtAfter;
      orbit = stepOrbitSegment(orbit, dtAfter, true, causalElapsedSeconds);
      climate = stepClimate(climate, dtAfter, 0.0, config.humanPowerMultiplier);
    } else {
      climate = buildClimateState(
        climate.surfaceTempK,
        climate.oceanTempK,
        climate.iceThicknessM,
        0.0,
        config.humanPowerMultiplier
      );
    }
  } else {
    // Standard single-regime step (either fully pre-horizon, fully post-horizon, or normal solar)
    elapsedSeconds += dtSeconds;
    if (config.zeroSolarActive) {
      causalElapsedSeconds += dtSeconds;
    }
    orbit = stepOrbitSegment(
      orbit,
      dtSeconds,
      config.zeroSolarActive,
      causalElapsedSeconds
    );
    const localSolar =
      config.zeroSolarActive && !orbit.causalHorizonReached
        ? climate.effectiveSolarFraction
        : config.zeroSolarActive
          ? 0.0
          : config.solarOutput;
    climate = stepClimate(climate, dtSeconds, localSolar, config.humanPowerMultiplier);
  }

  const atmosphere = computeAtmosphereState(climate.surfaceTempK);
  const history = appendHistory(
    state.history,
    makeSample(elapsedSeconds, climate, atmosphere.pressureAtm)
  );

  return {
    elapsedSeconds,
    causalElapsedSeconds,
    config,
    orbit,
    climate,
    atmosphere,
    history,
  };
}

/**
 * Applies one of the 5 named astrophysical test scenarios cleanly.
 */
export function applyScenario(
  state: SimulationState,
  scenarioId: ScenarioId
): SimulationState {
  switch (scenarioId) {
    case 'baseline': {
      return createInitialState();
    }

    case 'zero_solar': {
      // Test 1: Start from clean baseline Earth and launch the 08m 19s causal wavefront
      const base = createInitialState();
      const config: SimulationConfig = {
        solarOutput: 0.0,
        zeroSolarActive: true,
        causalEventTime: 0,
        humanPowerMultiplier: 0,
        activeScenario: 'zero_solar',
      };
      return {
        ...base,
        config,
      };
    }

    case 'human_capacity': {
      // Test 2: If already deeply frozen under zero solar, activate 1x (20 TW) human power in-place;
      // otherwise initialize directly into the cryogenic frozen state so the +3.3 °C delta is immediate.
      const alreadyCryogenic =
        state.config.zeroSolarActive &&
        state.orbit.causalHorizonReached &&
        state.climate.surfaceTempK < 80;

      if (alreadyCryogenic) {
        const config: SimulationConfig = {
          ...state.config,
          solarOutput: 0.0,
          zeroSolarActive: true,
          humanPowerMultiplier: 1,
          activeScenario: 'human_capacity',
        };
        const climate = buildClimateState(
          state.climate.surfaceTempK,
          state.climate.oceanTempK,
          state.climate.iceThicknessM,
          0.0,
          1
        );
        const atmosphere = computeAtmosphereState(climate.surfaceTempK);
        return {
          ...state,
          config,
          climate,
          atmosphere,
        };
      }

      return createCryogenicFrozenState(1, 'human_capacity');
    }

    case 'precision_margin': {
      // Test 3: -8% solar reduction (92% output) starting from warm baseline Earth
      const base = createInitialState();
      const config: SimulationConfig = {
        solarOutput: 0.92,
        zeroSolarActive: false,
        causalEventTime: 0,
        humanPowerMultiplier: 0,
        activeScenario: 'precision_margin',
      };
      const climate = buildClimateState(
        base.climate.surfaceTempK,
        base.climate.oceanTempK,
        0,
        0.92,
        0
      );
      const atmosphere = computeAtmosphereState(climate.surfaceTempK);
      return {
        ...base,
        config,
        climate,
        atmosphere,
        history: [makeSample(0, climate, atmosphere.pressureAtm)],
      };
    }

    case 'al_qayyum': {
      // Restore: 100% solar output, re-bind orbit cleanly, smoothly thaw ice & restore atmosphere
      const config: SimulationConfig = {
        solarOutput: 1.0,
        zeroSolarActive: false,
        causalEventTime: 0,
        humanPowerMultiplier: 0,
        activeScenario: 'al_qayyum',
      };
      const orbit = state.orbit.isBound
        ? {
            ...state.orbit,
            causalWaveRadius: 0,
            causalProgress: 0,
            causalHorizonReached: false,
            releasePosition: null,
            releaseTangent: null,
            releaseAngleRad: null,
            tangentDriftAU: 0,
          }
        : rebindOrbitState(state.orbit.releaseAngleRad ?? state.orbit.angleRad);

      const climate = buildClimateState(
        state.climate.surfaceTempK,
        state.climate.oceanTempK,
        state.climate.iceThicknessM,
        1.0,
        0
      );
      const atmosphere = computeAtmosphereState(climate.surfaceTempK);

      return {
        ...state,
        causalElapsedSeconds: 0,
        config,
        orbit,
        climate,
        atmosphere,
      };
    }
  }
}

/**
 * Sets emitted solar flux fraction in [0, 1].
 * Setting fraction to 0 initiates the relativistic causal wavefront from the Sun.
 */
export function setSolarOutput(
  state: SimulationState,
  fraction: number
): SimulationState {
  const clamped = clamp(fraction, 0, 1);

  if (clamped === 0) {
    if (state.config.zeroSolarActive) {
      return state;
    }
    const config: SimulationConfig = {
      ...state.config,
      solarOutput: 0,
      zeroSolarActive: true,
      causalEventTime: state.elapsedSeconds,
      activeScenario:
        state.config.humanPowerMultiplier > 0 ? 'human_capacity' : 'zero_solar',
    };
    return {
      ...state,
      causalElapsedSeconds: 0,
      config,
    };
  }

  // Non-zero solar flux: clear zero-solar causal wave and re-bind orbit if previously unbound
  const orbit = state.orbit.isBound
    ? {
        ...state.orbit,
        causalWaveRadius: 0,
        causalProgress: 0,
        causalHorizonReached: false,
        releasePosition: null,
        releaseTangent: null,
        releaseAngleRad: null,
        tangentDriftAU: 0,
      }
    : rebindOrbitState(state.orbit.releaseAngleRad ?? state.orbit.angleRad);

  const nextScenario: ScenarioId =
    clamped >= 0.999
      ? state.config.activeScenario === 'al_qayyum'
        ? 'al_qayyum'
        : 'baseline'
      : 'precision_margin';

  const config: SimulationConfig = {
    ...state.config,
    solarOutput: clamped,
    zeroSolarActive: false,
    causalEventTime: 0,
    activeScenario: nextScenario,
  };

  const climate = buildClimateState(
    state.climate.surfaceTempK,
    state.climate.oceanTempK,
    state.climate.iceThicknessM,
    clamped,
    config.humanPowerMultiplier
  );
  const atmosphere = computeAtmosphereState(climate.surfaceTempK);

  return {
    ...state,
    causalElapsedSeconds: 0,
    config,
    orbit,
    climate,
    atmosphere,
  };
}

/**
 * Sets global human primary power multiplier (e.g., 0, 1, 10, 100 where 1x = 20 TW).
 */
export function setHumanPowerMultiplier(
  state: SimulationState,
  mult: number
): SimulationState {
  const safeMult = Number.isFinite(mult) ? Math.max(0, mult) : 0;
  const config: SimulationConfig = {
    ...state.config,
    humanPowerMultiplier: safeMult,
  };
  const climate = buildClimateState(
    state.climate.surfaceTempK,
    state.climate.oceanTempK,
    state.climate.iceThicknessM,
    state.climate.effectiveSolarFraction,
    safeMult
  );
  const atmosphere = computeAtmosphereState(climate.surfaceTempK);

  return {
    ...state,
    config,
    climate,
    atmosphere,
  };
}

/**
 * Returns the ideal smooth simulated `secondsPerSecond` pacing for each YouTube script beat
 * so real-time playback hits every narrative milestone cleanly without jarring speed jumps.
 */
export function computeBeatTimeScale(
  beat: ScriptBeatId,
  state: SimulationState
): number {
  switch (beat) {
    case 'hook_wave': {
      // 00:00 -> 08:19 plays calmly over ~12 real seconds (~42 s/s);
      // after causal impact, smoothly ramps to 3,600 s/s (1 hr/s) so Earth visibly flies into deep space.
      if (!state.orbit.causalHorizonReached) {
        return 42;
      }
      const postHorizonS = Math.max(0, state.causalElapsedSeconds - CAUSAL_DELAY_S);
      const ramp = smoothstep01(postHorizonS / 1800);
      return lerp(42, 3600, ramp);
    }

    case 'freeze_out': {
      // C-infinity smooth exponential time-warp from post-08:19 blackout:
      // ~2.6s -> Week 2 (-17 °C) | ~7.7s -> Year 1 (-71 °C) | ~12.3s -> Year 15 (-205 °C, air snowout)
      // ~15.6s -> Year 100 (-232 °C, 0.00 atm) | ~19.5s -> Year 1,000 (-237.4 °C, FROZEN VACUUM).
      const postS = Math.max(0, state.causalElapsedSeconds - CAUSAL_DELAY_S);
      const t0 = 4 * SECONDS_PER_DAY;
      const rawRate = 0.586 * (postS + t0);
      return Math.min(rawRate, 250 * SECONDS_PER_YEAR);
    }

    case 'human_capacity': {
      // Hold rock-steady at -237.4 °C while core-only (0x); when 20 TW (1x+) switches ON,
      // glide smoothly from -237.4 °C to -234.1 °C (+3.3 °C) over ~5–6 real seconds.
      if (state.config.humanPowerMultiplier <= 0) {
        return 1;
      }
      return 34 * SECONDS_PER_YEAR;
    }

    case 'precision_margin': {
      // While HUD visibly dims solarOutput from 100% -> 92%, hold calm 1 s/s (+15.0 °C).
      if (state.config.solarOutput > 0.925) {
        return 1;
      }

      const ice = state.climate.iceCoverage;
      // Phase 1: Initial cooling from +15.0 °C toward polar ice onset (~3–4s)
      if (ice <= 0.01 || state.climate.surfaceTempK > 282.2) {
        return 8.5 * SECONDS_PER_YEAR;
      }

      // Phase 2: Critical visible polar-to-equator ice march (1% -> 96%).
      // Probe instantaneous d(iceCoverage)/dt_sim so ice advances smoothly at ~7.2% per real second
      // (~12–14 full real seconds across the runaway Snowball cliff!).
      if (ice < 0.96) {
        const probeDt = 0.02 * SECONDS_PER_YEAR;
        const nextClimate = stepClimate(
          state.climate,
          probeDt,
          state.config.solarOutput,
          state.config.humanPowerMultiplier
        );
        const dIcePerSimSec = (nextClimate.iceCoverage - ice) / probeDt;
        if (dIcePerSimSec > 1e-12) {
          const targetIcePerRealSec = 0.072; // ~7.2%/s -> 5%..95% in ~12.5s
          return clamp(
            targetIcePerRealSec / dIcePerSimSec,
            0.03 * SECONDS_PER_YEAR,
            4.5 * SECONDS_PER_YEAR
          );
        }
        return 2.5 * SECONDS_PER_YEAR;
      }

      // Phase 3: Post-freeze settle cleanly to -50.2 °C (223 K)
      return 12 * SECONDS_PER_YEAR;
    }

    case 'al_qayyum': {
      // Pairs with stepAlQayyumRestoration (tau = 1.25 s) for a ~5-second visual melt & atmosphere return.
      return 1;
    }
  }
}

/**
 * Transitions the simulation cleanly to the exact physical starting condition for a YouTube script beat.
 */
export function applyScriptBeat(
  state: SimulationState,
  beat: ScriptBeatId
): SimulationState {
  switch (beat) {
    case 'hook_wave': {
      return applyScenario(state, 'zero_solar');
    }

    case 'freeze_out': {
      // Jump straight to right after the 08:19 blackout (t_causal = 500 s) ready for Weeks -> Year 1 -> Centuries
      const zeroStart = applyScenario(state, 'zero_solar');
      return stepSimulation(zeroStart, 500);
    }

    case 'human_capacity': {
      // Start on dark frozen Earth sustained by the core alone (-237.4 °C, 0.00 atm, 100% ice, humanPower = 0)
      // so HUD can flip 20 TW (1x) ON at t_beat = 2.5 s for unmistakable storytelling.
      return createCryogenicFrozenState(0, 'human_capacity');
    }

    case 'precision_margin': {
      // Start at bright 100% sunlit baseline (+15.0 °C, 0% ice, 1.00 atm) so HUD visibly dims
      // solarOutput 1.00 -> 0.92 over 0.6s–4.0s before the slow ~18–22s Snowball ice sweep.
      const base = createInitialState();
      return {
        ...base,
        config: {
          ...base.config,
          solarOutput: 1.0,
          activeScenario: 'precision_margin',
        },
      };
    }

    case 'al_qayyum': {
      // If currently frozen, melt smoothly from current cold state; if already warm,
      // seed a frozen planet first so triggering Beat 5 always delivers the 5s melt & atmosphere reveal.
      if (state.climate.surfaceTempK < 260) {
        return applyScenario(state, 'al_qayyum');
      }
      const frozenSeed: SimulationState = {
        ...state,
        climate: buildClimateState(90.0, T_FREEZE_K, 3.2, 0.0, 0),
        atmosphere: computeAtmosphereState(90.0),
      };
      return applyScenario(frozenSeed, 'al_qayyum');
    }
  }
}
