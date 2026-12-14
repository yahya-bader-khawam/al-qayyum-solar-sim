/**
 * Frozen shared TypeScript contracts for Al-Qayyum // Solar Sustenance Simulator.
 * ZERO DOM or Three.js imports permitted anywhere in src/physics/.
 */

export type AtmosphereStatus =
  | 'BREATHABLE'
  | 'LIQUID AIR RAIN'
  | 'AIR SNOWOUT'
  | 'FROZEN VACUUM';

export type CameraPreset = 1 | 2 | 3 | 4;

export type ScenarioId =
  | 'baseline'
  | 'zero_solar'
  | 'human_capacity'
  | 'precision_margin'
  | 'al_qayyum';

export interface Vec2 {
  x: number; // SI meters
  y: number; // SI meters
}

export interface TelemetrySample {
  timeSeconds: number;
  surfaceTempC: number;
  surfaceTempK: number;
  pressureAtm: number;
  iceCoverage: number; // 0..1
}

export interface SimulationConfig {
  /** Target solar flux fraction emitted by the Sun (0.0 .. 1.0) */
  solarOutput: number;
  /** True when solar flux transitions to 0 at causalEventTime, launching causal wavefront R = c*t */
  zeroSolarActive: boolean;
  /** Simulation timestamp (s) when zero-solar transition began */
  causalEventTime: number;
  /** Human primary power multiplier (0, 1, 10, 100) where 1x = 20 TW */
  humanPowerMultiplier: number;
  /** Active scenario preset identifier */
  activeScenario: ScenarioId;
}

export interface OrbitState {
  /** Heliocentric 2D position in SI meters */
  position: Vec2;
  /** Heliocentric 2D velocity in SI m/s */
  velocity: Vec2;
  /** Current heliocentric distance ||r|| in SI meters */
  distance: number;
  /** Current speed ||v|| in SI m/s */
  speed: number;
  /** Expanding relativistic causal shockwave radius R_wave = c * dt (meters) */
  causalWaveRadius: number;
  /** Normalized causal wavefront progress R_wave / r_0 (0 at t=0, >= 1.0 at t >= 499.0 s) */
  causalProgress: number;
  /** True once R_wave >= ||r|| (causal horizon reaches Earth at t = 499.0 s) */
  causalHorizonReached: boolean;
  /** True while Earth remains gravitationally bound in orbit */
  isBound: boolean;
  /** Heliocentric position in SI meters where orbit snapped to tangential drift */
  releasePosition: Vec2 | null;
  /** Unit tangent direction of travel at causal release */
  releaseTangent: Vec2 | null;
  /** Current orbital angle in radians (atan2(y, x)) */
  angleRad: number;
  /** Angle in radians at release (for exact 3D visual tangent vector alignment) */
  releaseAngleRad: number | null;
  /** Normalized tangential drift distance in AU since causal release */
  tangentDriftAU: number;
}

export interface ClimateState {
  /** Global mean surface temperature T_s in Kelvin */
  surfaceTempK: number;
  /** Global mean surface temperature T_s in Celsius */
  surfaceTempC: number;
  /** Active upper ocean mixed-layer temperature T_o in Kelvin */
  oceanTempK: number;
  /** Sea-ice lid thickness h_ice in meters */
  iceThicknessM: number;
  /** Global ice coverage fraction in [0, 1] */
  iceCoverage: number;
  /** Planetary Bond albedo alpha(T_s) in [0.30, 0.62] */
  albedo: number;
  /** Effective infrared emissivity eps_eff(T_s) in [0.6095, 1.00] */
  emissivity: number;
  /** Effective solar fraction currently felt locally at Earth */
  effectiveSolarFraction: number;
  /** Globally absorbed solar power in TW (~121,500 TW at baseline) */
  absorbedSolarTW: number;
  /** Global human primary power in TW (20 TW * multiplier) */
  humanPowerTW: number;
  /** Global geothermal power in TW (47 TW) */
  geothermalPowerTW: number;
  /** Net surface energy flux in W/m^2 */
  netFluxWm2: number;
}

export interface AtmosphereState {
  /** Total atmospheric surface pressure in atm */
  pressureAtm: number;
  /** N2 partial pressure in atm */
  pN2Atm: number;
  /** O2 partial pressure in atm */
  pO2Atm: number;
  /** Trace gas (Ar, etc.) partial pressure in atm */
  pTraceAtm: number;
  /** Physical atmospheric condensation phase */
  status: AtmosphereStatus;
}

export interface SimulationState {
  /** Total elapsed simulated time in seconds */
  elapsedSeconds: number;
  /** Elapsed seconds since zero-solar causal event started */
  causalElapsedSeconds: number;
  config: SimulationConfig;
  orbit: OrbitState;
  climate: ClimateState;
  atmosphere: AtmosphereState;
  /** Ring buffer of telemetry history samples for HUD sparklines */
  history: TelemetrySample[];
}

export interface TimeScalePreset {
  id: string;
  label: string;
  sublabel: string;
  /** Simulated seconds per real wall-clock second */
  secondsPerSecond: number;
}
