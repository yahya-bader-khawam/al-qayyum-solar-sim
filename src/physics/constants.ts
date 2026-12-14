/**
 * Physical & astrophysical SI constants for Al-Qayyum // Solar Sustenance Simulator.
 * ZERO DOM or Three.js imports permitted anywhere in src/physics/.
 */

import type { TimeScalePreset } from './types';

// Fundamental & Orbital SI Constants
export const G = 6.67430e-11; // m^3 kg^-1 s^-2 (gravitational constant)
export const M_SUN = 1.98847e30; // kg (solar mass)
export const R_AU = 1.4959787e11; // m (1 Astronomical Unit)
export const V_ORBIT = 29784.7; // m/s (Earth mean orbital speed)
export const C_LIGHT = 2.99792458e8; // m/s (speed of light in vacuum)
export const CAUSAL_DELAY_S = R_AU / C_LIGHT; // ~499.0048 s (08m 19s)

// Planetary Geometry & Radiation Constants
export const R_EARTH = 6.371e6; // m (Earth mean radius)
export const A_EARTH = 4 * Math.PI * R_EARTH * R_EARTH; // ~5.1006447e14 m^2
export const S0 = 1361; // W/m^2 (Total Solar Irradiance at 1 AU)
export const SIGMA = 5.670374e-8; // W m^-2 K^-4 (Stefan-Boltzmann constant)
export const KELVIN_OFFSET = 273.15; // K

// Surface Fractions & Internal / Human Power Budgets
export const F_OCEAN = 0.71;
export const F_LAND = 0.29;
export const P_GEO_TW = 47; // TW (global geothermal heat flow)
export const P_GEO_WM2 = (P_GEO_TW * 1e12) / A_EARTH; // ~0.092145 W/m^2
export const P_HUMAN_TW = 20; // TW (generous global human primary power)
export const P_HUMAN_WM2 = (P_HUMAN_TW * 1e12) / A_EARTH; // ~0.039211 W/m^2
export const ABSORBED_SOLAR_BASELINE_TW = ((S0 * (1 - 0.30)) / 4) * (A_EARTH / 1e12); // ~121,485 TW

// Climate Thermal Inertia & Phase Transition Constants
export const C_SURFACE = 1.5e7; // J m^-2 K^-1 (atmosphere + surface skin layer)
export const C_OCEAN = 4.0e8; // J m^-2 K^-1 (active upper ocean mixed layer)
export const T_BASELINE_K = 288.15; // K (+15.0 °C baseline Earth)
export const T_FREEZE_K = 271.3; // K (-1.85 °C seawater freezing point)
export const T_ALBEDO_WARM_K = 283.5; // K (upper ice-albedo transition threshold)
export const T_ALBEDO_COLD_K = 255.0; // K (full snowball albedo threshold)
export const ALBEDO_WARM = 0.30;
export const ALBEDO_COLD = 0.62;
export const EMISSIVITY_BASELINE = 0.6095;
export const EMISSIVITY_SNOWBALL = 0.85;
export const EMISSIVITY_VACUUM = 1.00;
export const GAMMA_OPEN = 15; // W m^-2 K^-1 (open-ocean surface exchange coefficient)

// Stefan Sea-Ice Constants
export const K_ICE = 2.2; // W m^-1 K^-1 (thermal conductivity of sea ice)
export const RHO_ICE = 917; // kg m^-3 (density of ice)
export const L_FUSION = 3.34e5; // J kg^-1 (latent heat of fusion)
export const H_ICE_MIN = 0.05; // m (minimum conductive skin thickness)

// Ideal Gas Constant & Atmospheric Condensation Constants (Clausius-Clapeyron)
export const R_GAS = 8.3145; // J mol^-1 K^-1
export const N2_P0_ATM = 0.78;
export const N2_T_BOIL_K = 77.36;
export const N2_DH_VAP = 5577; // J/mol
export const O2_P0_ATM = 0.21;
export const O2_T_BOIL_K = 90.19;
export const O2_DH_VAP = 6820; // J/mol
export const TRACE_P0_ATM = 0.01;

// Time Conversion Constants
export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;
export const SECONDS_PER_DAY = 86400;
export const SECONDS_PER_YEAR = 31557600; // Julian year (365.25 days)

/** Logarithmic simulation time-scale presets for the HUD scrubber */
export const TIME_SCALE_PRESETS: readonly TimeScalePreset[] = [
  {
    id: '1x',
    label: '1x',
    sublabel: 'Real-Time',
    secondsPerSecond: 1,
  },
  {
    id: '60x',
    label: '60x',
    sublabel: '08:19 in 8s',
    secondsPerSecond: 60,
  },
  {
    id: '1d',
    label: '1 Day/s',
    sublabel: 'Daily Drift',
    secondsPerSecond: SECONDS_PER_DAY,
  },
  {
    id: '1y',
    label: '1 Yr/s',
    sublabel: 'Annual Freeze',
    secondsPerSecond: SECONDS_PER_YEAR,
  },
  {
    id: '100y',
    label: '100 Yr/s',
    sublabel: 'Century Scale',
    secondsPerSecond: 100 * SECONDS_PER_YEAR,
  },
  {
    id: '1000y',
    label: '1,000 Yr/s',
    sublabel: 'Deep Cryo',
    secondsPerSecond: 1000 * SECONDS_PER_YEAR,
  },
];
