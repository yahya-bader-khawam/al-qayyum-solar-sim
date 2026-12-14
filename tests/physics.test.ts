import { describe, expect, it } from 'vitest';
import {
  applyScenario,
  applyScriptBeat,
  computeBeatTimeScale,
  computeGravitationalAcceleration,
  createInitialState,
  setHumanPowerMultiplier,
  setSolarOutput,
  stepSimulation,
} from '../src/physics';
import type { SimulationState } from '../src/physics/types';

const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_YEAR = 365.25 * SECONDS_PER_DAY;

interface MinimalFs {
  readdirSync(
    path: string,
    options: { withFileTypes: true },
  ): Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
  readFileSync(path: string, encoding: 'utf8'): string;
  existsSync(path: string): boolean;
}

async function loadNodeFs(): Promise<MinimalFs> {
  const mod = await import('node:fs' as string);
  return (mod.default ?? mod) as MinimalFs;
}

function advance(
  initial: SimulationState,
  totalSeconds: number,
  stepSeconds: number,
): SimulationState {
  let state = initial;
  let remaining = totalSeconds;
  while (remaining > 1e-9) {
    const dt = Math.min(stepSeconds, remaining);
    state = stepSimulation(state, dt);
    remaining -= dt;
  }
  return state;
}

function collectFiles(fs: MinimalFs, dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      collectFiles(fs, fullPath, out);
    } else if (entry.isFile()) {
      out.push(fullPath);
    }
  }
  return out;
}

describe('Al-Qayyum // Solar Sustenance Simulator — Physics Verification Suite', () => {
  it('Invariant 1 (Causal Horizon): bound at 498 s, unbound & linear tangent at 500 s (crossing 499.0 ± 1 s)', () => {
    let state = applyScenario(createInitialState(), 'zero_solar');

    // Advance to t = 498 s (must still be bound before 499.0 s causal horizon)
    state = advance(state, 498, 1);

    const accelBefore = computeGravitationalAcceleration(state.orbit);
    const accelMagBefore = Math.hypot(accelBefore.x, accelBefore.y);
    const radialDotBefore =
      accelBefore.x * state.orbit.position.x + accelBefore.y * state.orbit.position.y;

    expect(state.orbit.isBound).toBe(true);
    expect(state.orbit.causalHorizonReached).toBe(false);
    expect(accelMagBefore).toBeGreaterThan(0.005); // ~0.00593 m/s^2 at 1 AU
    expect(radialDotBefore).toBeLessThan(0); // strictly inward toward Sun
    expect(state.climate.effectiveSolarFraction).toBeGreaterThan(0);

    // Step finely across 498 s -> 500 s to pin exact causal crossing time
    let crossingTime: number | null = null;
    for (let i = 0; i < 20; i++) {
      const wasBound = state.orbit.isBound;
      state = stepSimulation(state, 0.1);
      if (wasBound && !state.orbit.isBound && crossingTime === null) {
        crossingTime = state.causalElapsedSeconds;
      }
    }

    expect(crossingTime).not.toBeNull();
    expect(Math.abs((crossingTime as number) - 499.0)).toBeLessThanOrEqual(1.0);

    // At t = 500 s: unbound, zero gravity, zero effective solar flux
    const accelAfter = computeGravitationalAcceleration(state.orbit);
    expect(state.orbit.isBound).toBe(false);
    expect(state.orbit.causalHorizonReached).toBe(true);
    expect(accelAfter.x).toBe(0);
    expect(accelAfter.y).toBe(0);
    expect(state.climate.effectiveSolarFraction).toBe(0);
    expect(state.orbit.releasePosition).not.toBeNull();
    expect(state.orbit.releaseTangent).not.toBeNull();

    // Verify pure linear tangential motion after release
    const p1 = { ...state.orbit.position };
    const v1 = { ...state.orbit.velocity };
    const stateLater = advance(state, 1000, 100);
    const p2 = stateLater.orbit.position;
    const v2 = stateLater.orbit.velocity;

    expect(v2.x).toBeCloseTo(v1.x, 6);
    expect(v2.y).toBeCloseTo(v1.y, 6);

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    const speed = Math.hypot(v1.x, v1.y);
    expect(dist).toBeCloseTo(speed * 1000, 2);

    const tangent = stateLater.orbit.releaseTangent!;
    const alignment = (dx * tangent.x + dy * tangent.y) / dist;
    expect(alignment).toBeGreaterThan(0.999999);
  });

  it('Invariant 2 (Baseline Stability): 100 years at solarOutput = 1.00 holds 288.15 ± 0.5 K, 1.00 ± 0.01 atm, ~121,500 TW', () => {
    let state = createInitialState();
    state = setSolarOutput(state, 1.0);
    state = setHumanPowerMultiplier(state, 0);

    state = advance(state, 100 * SECONDS_PER_YEAR, SECONDS_PER_YEAR);

    expect(Math.abs(state.climate.surfaceTempK - 288.15)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(state.climate.surfaceTempC - 15.0)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(state.atmosphere.pressureAtm - 1.0)).toBeLessThanOrEqual(0.01);
    expect(state.atmosphere.status).toBe('BREATHABLE');
    expect(state.climate.absorbedSolarTW).toBeGreaterThan(120_500);
    expect(state.climate.absorbedSolarTW).toBeLessThan(122_500);
  });

  it('Invariant 3 (Test 1 Cryogenic Convergence): zero_solar with 0x human power hits Week 2, Year 1 (~-70 °C), and converges to -237.4 ± 0.5 °C & FROZEN VACUUM', () => {
    let state = applyScenario(createInitialState(), 'zero_solar');
    state = setHumanPowerMultiplier(state, 0);

    // Cross causal horizon cleanly, then check Week 2 (14 days) and Year 1 (365.25 days)
    state = advance(state, 600, 60);
    state = advance(state, 14 * SECONDS_PER_DAY, SECONDS_PER_DAY);
    expect(state.climate.surfaceTempC).toBeLessThanOrEqual(-12);
    expect(state.climate.surfaceTempC).toBeGreaterThanOrEqual(-25);

    state = advance(state, SECONDS_PER_YEAR - 14 * SECONDS_PER_DAY, SECONDS_PER_DAY);
    expect(state.climate.surfaceTempC).toBeLessThanOrEqual(-62);
    expect(state.climate.surfaceTempC).toBeGreaterThanOrEqual(-78);

    // Integrate through multi-century freeze-out to exact cryogenic floor
    state = advance(state, 2_000 * SECONDS_PER_YEAR, 10 * SECONDS_PER_YEAR);

    expect(Math.abs(state.climate.surfaceTempC - -237.4)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(state.climate.surfaceTempK - 35.7)).toBeLessThanOrEqual(0.5);
    expect(state.atmosphere.pressureAtm).toBeLessThan(0.001);
    expect(state.atmosphere.status).toBe('FROZEN VACUUM');

    // Verify script-beat pacing helpers + smooth Al-Qayyum restoration (100% -> 0% ice, 0.00 -> 1.00 atm)
    const hookState = applyScriptBeat(createInitialState(), 'hook_wave');
    expect(computeBeatTimeScale('hook_wave', hookState)).toBeGreaterThan(20);

    let restored = applyScriptBeat(state, 'al_qayyum');
    expect(restored.climate.iceCoverage).toBeGreaterThan(0.9);
    expect(restored.atmosphere.pressureAtm).toBeLessThan(0.01);
    for (let i = 0; i < 600; i++) {
      const dtSim = (1 / 60) * computeBeatTimeScale('al_qayyum', restored);
      restored = stepSimulation(restored, dtSim);
    }
    expect(restored.climate.iceCoverage).toBeLessThan(0.01);
    expect(Math.abs(restored.climate.surfaceTempC - 15.0)).toBeLessThanOrEqual(1.0);
    expect(Math.abs(restored.atmosphere.pressureAtm - 1.0)).toBeLessThanOrEqual(0.01);
    expect(restored.atmosphere.status).toBe('BREATHABLE');

    // Verify Beat 3 starts dark core-only (0x, -237.4 C) and Beat 4 starts bright 100% baseline with slow visible ice sweep
    const beat3Start = applyScriptBeat(createInitialState(), 'human_capacity');
    expect(beat3Start.config.humanPowerMultiplier).toBe(0);
    expect(Math.abs(beat3Start.climate.surfaceTempC - -237.4)).toBeLessThanOrEqual(0.5);

    let beat4 = applyScriptBeat(createInitialState(), 'precision_margin');
    expect(beat4.config.solarOutput).toBeCloseTo(1.0, 6);
    expect(beat4.climate.iceCoverage).toBeLessThan(0.01);
    beat4 = setSolarOutput(beat4, 0.92);
    let tIce5: number | null = null;
    let tIce95: number | null = null;
    for (let f = 0; f < 1800; f++) {
      const dtSim = (1 / 60) * computeBeatTimeScale('precision_margin', beat4);
      beat4 = stepSimulation(beat4, dtSim);
      if (tIce5 === null && beat4.climate.iceCoverage >= 0.05) tIce5 = f / 60;
      if (tIce95 === null && beat4.climate.iceCoverage >= 0.95) {
        tIce95 = f / 60;
        break;
      }
    }
    expect(tIce5).not.toBeNull();
    expect(tIce95).not.toBeNull();
    const sweepDurationSec = (tIce95 as number) - (tIce5 as number);
    expect(sweepDurationSec).toBeGreaterThanOrEqual(10);
    expect(sweepDurationSec).toBeLessThanOrEqual(18);
  });

  it('Invariant 4 (Test 2 Human Capacity Delta): 20 TW (1x) at zero solar raises equilibrium to -234.1 ± 0.5 °C (ΔT = +3.3 ± 0.2 °C)', () => {
    // Run zero-solar 0x baseline to cryogenic equilibrium
    let zeroState = applyScenario(createInitialState(), 'zero_solar');
    zeroState = setHumanPowerMultiplier(zeroState, 0);
    zeroState = advance(zeroState, 600, 60);
    zeroState = advance(zeroState, 2_000 * SECONDS_PER_YEAR, 10 * SECONDS_PER_YEAR);

    // Run zero-solar 1x (20 TW) to cryogenic equilibrium
    let humanState = applyScenario(createInitialState(), 'zero_solar');
    humanState = setHumanPowerMultiplier(humanState, 1);
    humanState = advance(humanState, 600, 60);
    humanState = advance(humanState, 2_000 * SECONDS_PER_YEAR, 10 * SECONDS_PER_YEAR);

    const deltaT = humanState.climate.surfaceTempC - zeroState.climate.surfaceTempC;

    expect(humanState.climate.humanPowerTW).toBeCloseTo(20, 6);
    expect(Math.abs(humanState.climate.surfaceTempC - -234.1)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(deltaT - 3.3)).toBeLessThanOrEqual(0.2);
  });

  it('Invariant 5 (Test 3 Snowball Earth Bifurcation): 0.92 (-8%) tips to >99% ice & -50.2 ± 1.5 °C while 0.93 (-7%) stays warm', () => {
    // -8% branch (solarOutput = 0.92) -> runaway Snowball Earth
    let snowball = setSolarOutput(createInitialState(), 0.92);
    snowball = setHumanPowerMultiplier(snowball, 0);
    snowball = advance(snowball, 300 * SECONDS_PER_YEAR, SECONDS_PER_YEAR);

    expect(snowball.climate.iceCoverage).toBeGreaterThan(0.99);
    expect(Math.abs(snowball.climate.surfaceTempC - -50.2)).toBeLessThanOrEqual(1.5);

    // -7% branch (solarOutput = 0.93) -> remains on warm branch
    let warm = setSolarOutput(createInitialState(), 0.93);
    warm = setHumanPowerMultiplier(warm, 0);
    warm = advance(warm, 300 * SECONDS_PER_YEAR, SECONDS_PER_YEAR);

    expect(warm.climate.surfaceTempC).toBeGreaterThan(0);
    expect(warm.climate.iceCoverage).toBeLessThan(0.5);
  });

  it('Invariant 6 (Purity & High-Adab Audit): zero three/DOM imports in src/physics/ and strict High-Adab copy across src/ & README.md', async () => {
    const fs = await loadNodeFs();
    const projectRoot = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(
      /\/$/,
      '',
    );

    const physicsFiles = collectFiles(fs, `${projectRoot}/src/physics`).filter((file) =>
      /\.(ts|tsx)$/.test(file),
    );
    expect(physicsFiles.length).toBeGreaterThan(0);

    const forbiddenPhysicsPatterns = [
      /from\s+['"]three(\/[^'"]*)?['"]/,
      /from\s+['"]@react-three\//,
      /\bwindow\b/,
      /\bdocument\b/,
      /\bHTMLElement\b/,
      /\bHTMLCanvasElement\b/,
      /\brequestAnimationFrame\b/,
    ];

    for (const file of physicsFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of forbiddenPhysicsPatterns) {
        expect(
          pattern.test(content),
          `Physics purity violation in ${file}: matched ${pattern}`,
        ).toBe(false);
      }
    }

    // Dynamic regex construction ensures the banned term never appears literally in tests
    const bannedPhraseRegex = new RegExp(['extinguish', 'sun'].join('\\s+'), 'i');
    const bannedIdentifierRegex = new RegExp(['sun', 'Extinguished'].join(''), 'i');

    const auditTargets = [
      ...collectFiles(fs, `${projectRoot}/src`).filter((file) =>
        /\.(ts|tsx|css)$/.test(file),
      ),
      `${projectRoot}/README.md`,
      `${projectRoot}/index.html`,
    ].filter((file) => fs.existsSync(file));

    expect(auditTargets.length).toBeGreaterThan(0);

    for (const file of auditTargets) {
      const content = fs.readFileSync(file, 'utf8');
      expect(
        bannedPhraseRegex.test(content),
        `High-Adab violation in ${file}: banned phrase found`,
      ).toBe(false);
      expect(
        bannedIdentifierRegex.test(content),
        `High-Adab violation in ${file}: banned identifier found`,
      ).toBe(false);
    }
  });
});
