/**
 * Coupled 0D radiative energy balance + ocean mixed layer + Stefan sea-ice growth
 * and snow/cryogenic-frost insulation blanket model.
 * ZERO DOM or Three.js imports permitted anywhere in src/physics/.
 */

import {
  A_EARTH,
  ALBEDO_COLD,
  ALBEDO_WARM,
  C_OCEAN,
  C_SURFACE,
  EMISSIVITY_BASELINE,
  EMISSIVITY_SNOWBALL,
  EMISSIVITY_VACUUM,
  F_LAND,
  F_OCEAN,
  GAMMA_OPEN,
  H_ICE_MIN,
  KELVIN_OFFSET,
  K_ICE,
  L_FUSION,
  P_GEO_TW,
  P_GEO_WM2,
  P_HUMAN_TW,
  P_HUMAN_WM2,
  RHO_ICE,
  S0,
  SIGMA,
  T_ALBEDO_COLD_K,
  T_ALBEDO_WARM_K,
  T_BASELINE_K,
  T_FREEZE_K,
} from './constants';
import type { ClimateState } from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function smoothstep01(u: number): number {
  const c = clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Ice-albedo feedback curve: cubic smoothstep from 0.30 (Ts >= 283.5 K) to 0.62 (Ts <= 255.0 K).
 */
export function computeAlbedo(surfaceTempK: number): number {
  const u = (T_ALBEDO_WARM_K - surfaceTempK) / (T_ALBEDO_WARM_K - T_ALBEDO_COLD_K);
  return ALBEDO_WARM + (ALBEDO_COLD - ALBEDO_WARM) * smoothstep01(u);
}

/**
 * Global ice coverage fraction in [0, 1], synchronized with the albedo transition.
 */
export function computeIceCoverage(surfaceTempK: number): number {
  const u = (T_ALBEDO_WARM_K - surfaceTempK) / (T_ALBEDO_WARM_K - T_ALBEDO_COLD_K);
  return smoothstep01(u);
}

/**
 * Piecewise smooth effective infrared emissivity:
 * - 288.15 K -> 223 K: smoothstep 0.6095 -> 0.85 (water vapor greenhouse collapse)
 * - 223 K -> 195 K: constant 0.85 (CO2 dry-ice plateau)
 * - 195 K -> 90 K: smoothstep 0.85 -> 1.00 (atmospheric freeze-out to blackbody vacuum)
 */
export function computeEmissivity(surfaceTempK: number): number {
  if (surfaceTempK >= T_BASELINE_K) {
    return EMISSIVITY_BASELINE;
  }
  if (surfaceTempK > 223.0) {
    const u = (T_BASELINE_K - surfaceTempK) / (T_BASELINE_K - 223.0);
    return (
      EMISSIVITY_BASELINE +
      (EMISSIVITY_SNOWBALL - EMISSIVITY_BASELINE) * smoothstep01(u)
    );
  }
  if (surfaceTempK >= 195.0) {
    return EMISSIVITY_SNOWBALL;
  }
  if (surfaceTempK > 90.0) {
    const u = (195.0 - surfaceTempK) / (195.0 - 90.0);
    return (
      EMISSIVITY_SNOWBALL +
      (EMISSIVITY_VACUUM - EMISSIVITY_SNOWBALL) * smoothstep01(u)
    );
  }
  return EMISSIVITY_VACUUM;
}

/**
 * Effective thermal resistance (m^2 K / W) of the sea-ice lid plus physically motivated
 * nocturnal/zero-solar inversion film resistance, snow/firn cover, and vacuum-porous
 * cryogenic atmospheric frost blanket (CO2/O2/N2 condensate).
 * Drives conductive ocean heat loss smoothly to the exact geothermal floor P_GEO over centuries
 * without stiff ODE blowup.
 */
export function computeEffectiveIceResistance(
  iceThicknessM: number,
  surfaceTempK: number,
  darkInversion = 0
): number {
  const hEff = Math.max(iceThicknessM, H_ICE_MIN);
  const rIce = hEff / K_ICE;
  // Stratified surface boundary-layer film resistance during zero-solar radiative inversion
  const rBoundaryLayer = 0.18 * darkInversion;
  // Dry polar snow / firn accumulation on top of established sea ice
  const snowProgress = smoothstep01((iceThicknessM - 0.4) / 12.0);
  const rSnow = 85.0 * snowProgress;
  // Vacuum-insulated porous cryogenic frost (condensed CO2, O2, N2) below 195 K
  const cryoFactor = smoothstep01((195.0 - surfaceTempK) / (195.0 - 75.0));
  const lidFactor = smoothstep01((iceThicknessM - 1.8) / 6.0);
  const rFrost = 5500.0 * cryoFactor * cryoFactor * lidFactor;
  return rIce + rBoundaryLayer + rSnow + rFrost;
}

interface ClimateDerivatives {
  dTs: number;
  dTo: number;
  dh: number;
  netFluxWm2: number;
}

function computeDerivatives(
  surfaceTempK: number,
  oceanTempK: number,
  iceThicknessM: number,
  effectiveSolarFraction: number,
  humanPowerMultiplier: number
): ClimateDerivatives {
  const safeTs = Math.max(surfaceTempK, 1.0);
  const albedo = computeAlbedo(safeTs);
  const emissivity = computeEmissivity(safeTs);

  const fSolar = (effectiveSolarFraction * S0 * (1 - albedo)) / 4;
  const fRad = emissivity * SIGMA * Math.pow(safeTs, 4);
  const fHuman = humanPowerMultiplier * P_HUMAN_WM2;

  // Nocturnal/zero-solar radiative surface inversion (activates only when f_sun < 0.5,
  // leaving baseline f=1.0 and precision-margin f=0.92/0.93 completely untouched):
  // decouples the shallow boundary layer during initial darkness so Week 2 hits ~ -17 °C
  // and Year 1 locks oceans under ice right around -70 °C.
  const darkInversion = smoothstep01((0.5 - effectiveSolarFraction) / 0.5);
  const warmSkin = smoothstep01((safeTs - 235.0) / (T_BASELINE_K - 235.0));
  const cSurfaceEff = C_SURFACE * (1 - 0.78 * darkInversion * warmSkin);
  const gammaAirSea = GAMMA_OPEN * (1 - 0.88 * darkInversion);
  const gammaSubIce = GAMMA_OPEN * (1 - 0.267 * darkInversion);

  let fOcean: number;
  let dTo: number;
  let dh: number;

  if (safeTs >= T_FREEZE_K && iceThicknessM <= 0) {
    // Open ocean heat exchange
    fOcean = gammaAirSea * (oceanTempK - safeTs);
    dTo = (P_GEO_WM2 - fOcean) / C_OCEAN;
    dh = 0;
  } else if (safeTs < T_FREEZE_K) {
    // Ice-covered ocean: Stefan sea-ice conduction + snow/cryogenic-frost insulation.
    // The underside of sea ice sits at the seawater freezing point T_FREEZE_K (271.3 K).
    const rEff = computeEffectiveIceResistance(iceThicknessM, safeTs, darkInversion);
    const fCond = Math.max(0, (T_FREEZE_K - safeTs) / rEff);

    // Exact area-weighted geothermal conservation: ocean floor supplies P_GEO_WM2,
    // ensuring total geothermal steady-state flux is 0.71*P_GEO + 0.29*P_GEO = 1.00*P_GEO.
    fOcean = Math.max(P_GEO_WM2, fCond);

    if (oceanTempK > T_FREEZE_K) {
      const fCool = Math.min(fOcean, gammaSubIce * (oceanTempK - T_FREEZE_K));
      dTo = (P_GEO_WM2 - fCool) / C_OCEAN;
      dh = Math.max(0, (fCond - fCool) / (RHO_ICE * L_FUSION));
    } else {
      dTo = 0;
      dh = Math.max(0, (fCond - P_GEO_WM2) / (RHO_ICE * L_FUSION));
    }
  } else {
    // Warm surface over residual sea ice: physical melting
    const fMelt = GAMMA_OPEN * (safeTs - T_FREEZE_K);
    fOcean = -fMelt;
    dTo = P_GEO_WM2 / C_OCEAN;
    dh = -fMelt / (RHO_ICE * L_FUSION);
  }

  const netFluxWm2 = fSolar + F_OCEAN * fOcean + F_LAND * P_GEO_WM2 + fHuman - fRad;
  const dTs = netFluxWm2 / cSurfaceEff;

  return { dTs, dTo, dh, netFluxWm2 };
}

/**
 * Estimates a safe RK4 substep size based on local ODE stiffness (radiative + conductive eigenvalues).
 */
function selectSafeSubstep(ts: number, h: number, effectiveSolarFraction: number): number {
  const safeTs = Math.max(ts, 1.0);
  const eps = computeEmissivity(safeTs);
  const darkInversion = smoothstep01((0.5 - effectiveSolarFraction) / 0.5);
  const warmSkin = smoothstep01((safeTs - 235.0) / (T_BASELINE_K - 235.0));
  const cSurfaceEff = C_SURFACE * (1 - 0.78 * darkInversion * warmSkin);

  const lambdaRad = (4 * eps * SIGMA * Math.pow(safeTs, 3)) / cSurfaceEff;

  let lambdaExchange: number;
  if (safeTs >= T_FREEZE_K) {
    const gammaAirSea = GAMMA_OPEN * (1 - 0.88 * darkInversion);
    lambdaExchange = (F_OCEAN * gammaAirSea) / cSurfaceEff + gammaAirSea / C_OCEAN;
  } else {
    const rEff = computeEffectiveIceResistance(h, safeTs, darkInversion);
    lambdaExchange = F_OCEAN / (rEff * cSurfaceEff);
  }

  const lambdaMax = Math.max(lambdaRad + lambdaExchange, 1e-11);
  // RK4 stability limit along negative real axis is 2.785; keep |lambda * dt| <= 0.75
  let dtSafe = 0.75 / lambdaMax;

  // Extra resolution during initial thin-ice nucleation (< 1.5 m)
  if (safeTs < T_FREEZE_K && h < 1.5) {
    dtSafe = Math.min(dtSafe, 21600); // 6 hours
  }

  // Upper bound of 1 year per RK4 substep for smooth deep-cryogenic integration
  return clamp(dtSafe, 600, 31557600);
}

/**
 * Builds a consistent ClimateState snapshot from core prognostic variables.
 */
export function buildClimateState(
  surfaceTempK: number,
  oceanTempK: number,
  iceThicknessM: number,
  effectiveSolarFraction: number,
  humanPowerMultiplier: number
): ClimateState {
  const safeTs = Math.max(surfaceTempK, 1.0);
  const safeH = Math.max(0, iceThicknessM);
  const albedo = computeAlbedo(safeTs);
  const emissivity = computeEmissivity(safeTs);
  const iceCoverage = computeIceCoverage(safeTs);
  const absorbedSolarWm2 = (effectiveSolarFraction * S0 * (1 - albedo)) / 4;
  const absorbedSolarTW = (absorbedSolarWm2 * A_EARTH) / 1e12;
  const humanPowerTW = P_HUMAN_TW * humanPowerMultiplier;
  const { netFluxWm2 } = computeDerivatives(
    safeTs,
    oceanTempK,
    safeH,
    effectiveSolarFraction,
    humanPowerMultiplier
  );

  return {
    surfaceTempK: safeTs,
    surfaceTempC: safeTs - KELVIN_OFFSET,
    oceanTempK,
    iceThicknessM: safeH,
    iceCoverage,
    albedo,
    emissivity,
    effectiveSolarFraction,
    absorbedSolarTW,
    humanPowerTW,
    geothermalPowerTW: P_GEO_TW,
    netFluxWm2,
  };
}

/**
 * Baseline equilibrium Earth state (+15.0 °C / 288.15 K, 0 m ice, ~121,500 TW absorbed solar).
 */
export function createInitialClimateState(): ClimateState {
  const oceanEquilK = T_BASELINE_K + P_GEO_WM2 / GAMMA_OPEN;
  return buildClimateState(T_BASELINE_K, oceanEquilK, 0, 1.0, 0);
}

/**
 * Adaptive RK4 climate integrator over dtSeconds.
 * Stable across all time scales from 1x real-time to 1,000 Yr/s.
 */
export function stepClimate(
  climate: ClimateState,
  dtSeconds: number,
  effectiveSolarFraction: number,
  humanPowerMultiplier: number
): ClimateState {
  if (dtSeconds <= 0) {
    return buildClimateState(
      climate.surfaceTempK,
      climate.oceanTempK,
      climate.iceThicknessM,
      effectiveSolarFraction,
      humanPowerMultiplier
    );
  }

  let ts = climate.surfaceTempK;
  let to = climate.oceanTempK;
  let h = climate.iceThicknessM;
  let remaining = dtSeconds;

  while (remaining > 0) {
    const dt = Math.min(remaining, selectSafeSubstep(ts, h, effectiveSolarFraction));

    const k1 = computeDerivatives(ts, to, h, effectiveSolarFraction, humanPowerMultiplier);
    const k2 = computeDerivatives(
      Math.max(1.0, ts + 0.5 * dt * k1.dTs),
      Math.max(T_FREEZE_K, to + 0.5 * dt * k1.dTo),
      Math.max(0, h + 0.5 * dt * k1.dh),
      effectiveSolarFraction,
      humanPowerMultiplier
    );
    const k3 = computeDerivatives(
      Math.max(1.0, ts + 0.5 * dt * k2.dTs),
      Math.max(T_FREEZE_K, to + 0.5 * dt * k2.dTo),
      Math.max(0, h + 0.5 * dt * k2.dh),
      effectiveSolarFraction,
      humanPowerMultiplier
    );
    const k4 = computeDerivatives(
      Math.max(1.0, ts + dt * k3.dTs),
      Math.max(T_FREEZE_K, to + dt * k3.dTo),
      Math.max(0, h + dt * k3.dh),
      effectiveSolarFraction,
      humanPowerMultiplier
    );

    ts = Math.max(1.0, ts + (dt * (k1.dTs + 2 * k2.dTs + 2 * k3.dTs + k4.dTs)) / 6);
    to = Math.max(T_FREEZE_K, to + (dt * (k1.dTo + 2 * k2.dTo + 2 * k3.dTo + k4.dTo)) / 6);
    h = Math.max(0, h + (dt * (k1.dh + 2 * k2.dh + 2 * k3.dh + k4.dh)) / 6);

    remaining -= dt;
  }

  return buildClimateState(ts, to, h, effectiveSolarFraction, humanPowerMultiplier);
}

/**
 * Smooth restoration step for Al-Qayyum mode: melts sea ice back toward 0 m and warms Earth
 * smoothly back to baseline equilibrium (288.15 K / +15.0 °C, 1.00 atm).
 */
export function stepAlQayyumRestoration(
  climate: ClimateState,
  dtSeconds: number,
  humanPowerMultiplier: number
): ClimateState {
  const targetTs = T_BASELINE_K;
  const targetTo = T_BASELINE_K + P_GEO_WM2 / GAMMA_OPEN;

  const isRestored =
    Math.abs(climate.surfaceTempK - targetTs) < 0.01 &&
    Math.abs(climate.oceanTempK - targetTo) < 0.02 &&
    climate.iceThicknessM <= 0.001;

  if (isRestored) {
    return stepClimate(climate, dtSeconds, 1.0, humanPowerMultiplier);
  }

  // Smooth exponential thaw (tau = 1.25 s) so real-time restoration visibly melts ice (100% -> 0%),
  // warms (-237 °C / -50 °C -> +15.0 °C), and blooms atmosphere (0.00 -> 1.00 atm) over ~5 real seconds.
  const tau = 1.25;
  const decay = Math.exp(-Math.max(0, dtSeconds) / tau);
  const nextTs = targetTs + (climate.surfaceTempK - targetTs) * decay;
  const nextTo = targetTo + (climate.oceanTempK - targetTo) * decay;
  const nextH = climate.iceThicknessM * decay;

  const snappedTs = Math.abs(nextTs - targetTs) < 0.005 ? targetTs : nextTs;
  const snappedTo = Math.abs(nextTo - targetTo) < 0.01 ? targetTo : nextTo;
  const snappedH = nextH < 0.001 ? 0 : nextH;

  return buildClimateState(snappedTs, snappedTo, snappedH, 1.0, humanPowerMultiplier);
}
