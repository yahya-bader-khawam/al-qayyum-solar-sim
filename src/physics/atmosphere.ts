/**
 * Clausius-Clapeyron atmospheric condensation model (N2, O2, trace gases).
 * ZERO DOM or Three.js imports permitted anywhere in src/physics/.
 */

import {
  N2_DH_VAP,
  N2_P0_ATM,
  N2_T_BOIL_K,
  O2_DH_VAP,
  O2_P0_ATM,
  O2_T_BOIL_K,
  R_GAS,
  TRACE_P0_ATM,
} from './constants';
import type { AtmosphereState, AtmosphereStatus } from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clausiusClapeyronPartialPressure(
  tempK: number,
  p0Atm: number,
  tBoilK: number,
  dHVap: number
): number {
  const safeT = Math.max(tempK, 1.0);
  const exponent = -(dHVap / R_GAS) * (1 / safeT - 1 / tBoilK);
  // Guard against overflow at warm temperatures where vapor pressure exceeds p0Atm
  if (exponent >= 0) {
    return p0Atm;
  }
  const vaporAtm = Math.exp(exponent);
  return Math.min(p0Atm, vaporAtm);
}

export function classifyAtmosphereStatus(pressureAtm: number): AtmosphereStatus {
  if (pressureAtm > 0.85) {
    return 'BREATHABLE';
  }
  if (pressureAtm >= 0.15) {
    return 'LIQUID AIR RAIN';
  }
  if (pressureAtm >= 0.005) {
    return 'AIR SNOWOUT';
  }
  return 'FROZEN VACUUM';
}

export function computeAtmosphereState(surfaceTempK: number): AtmosphereState {
  const pN2Atm = clausiusClapeyronPartialPressure(
    surfaceTempK,
    N2_P0_ATM,
    N2_T_BOIL_K,
    N2_DH_VAP
  );
  const pO2Atm = clausiusClapeyronPartialPressure(
    surfaceTempK,
    O2_P0_ATM,
    O2_T_BOIL_K,
    O2_DH_VAP
  );
  const pTraceAtm = TRACE_P0_ATM * clamp((surfaceTempK - 80) / 10, 0, 1);
  const pressureAtm = pN2Atm + pO2Atm + pTraceAtm;
  const status = classifyAtmosphereStatus(pressureAtm);

  return {
    pressureAtm,
    pN2Atm,
    pO2Atm,
    pTraceAtm,
    status,
  };
}
