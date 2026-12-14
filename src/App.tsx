import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  A_EARTH,
  TIME_SCALE_PRESETS,
  applyScenario,
  applyScriptBeat,
  computeBeatTimeScale,
  computeGravitationalAcceleration,
  createInitialState,
  setHumanPowerMultiplier,
  setSolarOutput,
  stepSimulation,
  type ScriptBeatId,
} from './physics';
import type { CameraPreset, SimulationState } from './physics/types';
import { SolarSystemScene } from './scene';
import type { CaptureCameraOffset } from './scene/captureClock';
import {
  TelemetryHUD,
  type OverlayMode,
  type TerminalLogLine,
} from './components/TelemetryHUD';
import { ControlDeck, SCRIPT_BEATS } from './components/ControlDeck';
import { AlQayyumOverlay } from './components/AlQayyumOverlay';

// Memoized 3D scene ensures throttled React HUD updates never reconcile <Canvas> or <EffectComposer>
const MemoSolarSystemScene = memo(SolarSystemScene);

const UI_SYNC_INTERVAL_MS = 75; // ~13.3 Hz smooth HUD refresh, zero 60Hz React churn
const TERMINAL_LOG_INTERVAL_MS = 120; // ~8.3 lines/sec live high-velocity solver stream
const MAX_TERMINAL_LINES = 5;

const SECONDS_PER_DAY = 86400;
const SECONDS_PER_YEAR = 31557600;
const KM_PER_AU = 149597870.7;

function getBeatCamera(beat: ScriptBeatId): CameraPreset {
  const found = SCRIPT_BEATS.find((b) => b.id === beat);
  return found ? found.camera : 1;
}

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function fmtSci(val: number, digits = 2): string {
  if (Math.abs(val) < 1e-12) {
    return '0.00';
  }
  const sign = val >= 0 ? '+' : '-';
  const mag = Math.abs(val).toExponential(digits).replace('e+', 'e');
  return `${sign}${mag}`;
}

function fmtSciUnsigned(val: number, digits = 2): string {
  if (Math.abs(val) < 1e-12) {
    return '0.00';
  }
  return Math.abs(val).toExponential(digits).replace('e+', 'e');
}

function formatDurationCompact(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < 3600) {
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    return `${String(mins).padStart(2, '0')}m${String(secs).padStart(2, '0')}s`;
  }
  if (s < SECONDS_PER_DAY) {
    return `${(s / 3600).toFixed(1)}h`;
  }
  if (s < SECONDS_PER_YEAR) {
    return `${(s / SECONDS_PER_DAY).toFixed(1)}d`;
  }
  const yr = s / SECONDS_PER_YEAR;
  if (yr < 100) {
    return `${yr.toFixed(2)}y`;
  }
  return `${Math.round(yr)}y`;
}

function formatSignedC(tempC: number): string {
  return `${tempC >= 0 ? '+' : ''}${tempC.toFixed(2)}C`;
}

function formatSignedFlux(wm2: number): string {
  const safe = Math.abs(wm2) < 0.005 ? 0 : wm2;
  return `${safe >= 0 ? '+' : ''}${safe.toFixed(2)}`;
}

/**
 * Formats one REAL multi-stage solver pipeline entry straight from SimulationState.
 * Rotates cleanly across the 4 actual physics stages (stageIndex = lineSeq % 4) so
 * every consecutive row carries distinct high-precision live simulation values.
 */
function buildRealTerminalEntry(
  id: number,
  iter: number,
  stageIndex: number,
  beat: ScriptBeatId,
  state: SimulationState,
  isHorizonEvent = false
): TerminalLogLine {
  const stepTag = `#${String(iter % 10000).padStart(4, '0')}`;
  const { orbit, climate, atmosphere, config } = state;
  const absorbedWm2 = (climate.absorbedSolarTW * 1e12) / A_EARTH;
  const stage = stageIndex & 3;

  // BEAT 1 (hook_wave): Real Verlet / Causal / Gravity / Radiative pipeline
  if (beat === 'hook_wave') {
    if (isHorizonEvent) {
      return {
        id,
        stepTag,
        stage: 'BREAK',
        text: 't=08:19 a=0.000 f=0.000 UNBOUND',
        tone: 'alert',
      };
    }

    const accelVec = computeGravitationalAcceleration(orbit);

    // Pre-horizon or bound orbit
    if (!config.zeroSolarActive || !orbit.causalHorizonReached) {
      switch (stage) {
        case 0:
          return {
            id,
            stepTag,
            stage: 'VERLET',
            text: `r=(${fmtSci(orbit.position.x, 2)},${fmtSci(orbit.position.y, 1)}) v=${Math.round(orbit.speed)}m/s`,
            tone: 'normal',
          };
        case 1:
          return {
            id,
            stepTag,
            stage: 'CAUSAL',
            text: config.zeroSolarActive
              ? `Rw=${fmtSciUnsigned(orbit.causalWaveRadius, 2)}m (${(orbit.causalProgress * 100).toFixed(2)}%) < ||r||`
              : `r=${(orbit.distance / 1.4959787e11).toFixed(4)}AU BOUND t=${formatDurationCompact(state.elapsedSeconds)}`,
            tone: config.zeroSolarActive ? 'gold' : 'normal',
          };
        case 2:
          return {
            id,
            stepTag,
            stage: 'GRAV',
            text: `a=(${fmtSci(accelVec.x, 2)},${fmtSci(accelVec.y, 1)}) f=${climate.effectiveSolarFraction.toFixed(3)}`,
            tone: 'normal',
          };
        default:
          return {
            id,
            stepTag,
            stage: 'RAD',
            text: `S=${absorbedWm2.toFixed(2)} Ts=${climate.surfaceTempK.toFixed(3)}K F=${formatSignedFlux(climate.netFluxWm2)}`,
            tone: 'normal',
          };
      }
    }

    // Post-08:19 Unbound inertial deep-space drift
    const driftKm = Math.round(Math.max(0, orbit.tangentDriftAU * KM_PER_AU));
    switch (stage) {
      case 0:
        return {
          id,
          stepTag,
          stage: 'DRIFT',
          text: `Δs=${driftKm.toLocaleString('en-US')}km (+${orbit.tangentDriftAU.toFixed(5)}AU)`,
          tone: 'alert',
        };
      case 1:
        return {
          id,
          stepTag,
          stage: 'VERLET',
          text: `r=(${fmtSci(orbit.position.x, 2)},${fmtSci(orbit.position.y, 1)}) a=0.000`,
          tone: 'alert',
        };
      case 2:
        return {
          id,
          stepTag,
          stage: 'STEFAN',
          text: `h=${climate.iceThicknessM.toFixed(3)}m Ts=${climate.surfaceTempK.toFixed(3)}K To=${climate.oceanTempK.toFixed(1)}K`,
          tone: 'normal',
        };
      default:
        return {
          id,
          stepTag,
          stage: 'FLUX',
          text: `F=${formatSignedFlux(climate.netFluxWm2)}W/m² P=${atmosphere.pressureAtm.toFixed(4)}atm`,
          tone: 'gold',
        };
    }
  }

  // BEAT 2 (freeze_out): Real RK4 / Stefan / Clausius-Clapeyron / Radiative pipeline
  if (beat === 'freeze_out') {
    const isVacuum = atmosphere.pressureAtm < 0.005;
    switch (stage) {
      case 0:
        return {
          id,
          stepTag,
          stage: 'RK4',
          text: `t=${formatDurationCompact(state.elapsedSeconds)} Ts=${climate.surfaceTempK.toFixed(3)}K F=${formatSignedFlux(climate.netFluxWm2)}`,
          tone: isVacuum ? 'alert' : 'normal',
        };
      case 1:
        return {
          id,
          stepTag,
          stage: 'STEFAN',
          text: `h=${climate.iceThicknessM.toFixed(2)}m ice=${(climate.iceCoverage * 100).toFixed(1)}% To=${climate.oceanTempK.toFixed(1)}K`,
          tone: 'normal',
        };
      case 2:
        return {
          id,
          stepTag,
          stage: 'CLAUS',
          text: `P=${atmosphere.pressureAtm.toFixed(3)} N2=${atmosphere.pN2Atm.toFixed(3)} O2=${atmosphere.pO2Atm.toFixed(3)}`,
          tone: isVacuum ? 'alert' : 'gold',
        };
      default:
        return {
          id,
          stepTag,
          stage: 'RAD',
          text: `ε=${climate.emissivity.toFixed(4)} α=${climate.albedo.toFixed(4)} Ts=${formatSignedC(climate.surfaceTempC)}`,
          tone: 'normal',
        };
    }
  }

  // BEAT 4 (precision_margin — Test 3): Real Solar / Albedo / RK4 / Orbit pipeline
  if (beat === 'precision_margin') {
    const elapsedYr = state.elapsedSeconds / SECONDS_PER_YEAR;
    const icePct = climate.iceCoverage * 100;
    const isLocked = icePct >= 98;
    switch (stage) {
      case 0:
        return {
          id,
          stepTag,
          stage: 'SOLAR',
          text: `f=${climate.effectiveSolarFraction.toFixed(4)} S=${absorbedWm2.toFixed(2)}W/m² t=${elapsedYr.toFixed(1)}y`,
          tone: config.solarOutput < 0.995 ? 'gold' : 'normal',
        };
      case 1:
        return {
          id,
          stepTag,
          stage: 'ALBEDO',
          text: `α=${climate.albedo.toFixed(4)} ice=${icePct.toFixed(2)}% To=${climate.oceanTempK.toFixed(1)}K`,
          tone: isLocked ? 'alert' : 'normal',
        };
      case 2:
        return {
          id,
          stepTag,
          stage: 'RK4',
          text: `ε=${climate.emissivity.toFixed(4)} F=${formatSignedFlux(climate.netFluxWm2)}W/m² h=${climate.iceThicknessM.toFixed(2)}m`,
          tone: 'normal',
        };
      default:
        return {
          id,
          stepTag,
          stage: 'ORBIT',
          text: `r=(${fmtSci(orbit.position.x, 2)},${fmtSci(orbit.position.y, 1)}) Ts=${climate.surfaceTempK.toFixed(2)}K`,
          tone: isLocked ? 'alert' : 'normal',
        };
    }
  }

  return {
    id,
    stepTag,
    stage: 'SIM',
    text: `Ts=${climate.surfaceTempK.toFixed(2)}K P=${atmosphere.pressureAtm.toFixed(3)}atm`,
    tone: 'normal',
  };
}

export default function App() {
  const isCaptureMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('capture') === '1';

  const simStateRef = useRef<SimulationState>(createInitialState());
  const [uiState, setUiState] = useState<SimulationState>(() => simStateRef.current);

  const [activeBeat, setActiveBeat] = useState<ScriptBeatId>('hook_wave');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>(1);
  const [overlayMode, setOverlayMode] = useState<OverlayMode>('broadcast');
  const [lastVisibleOverlay, setLastVisibleOverlay] = useState<'broadcast' | 'minimal'>('broadcast');
  const [fullscreenCapture, setFullscreenCapture] = useState<boolean>(isCaptureMode);

  const [autoPace, setAutoPace] = useState<boolean>(!isCaptureMode);
  const [activeTimeScaleId, setActiveTimeScaleId] = useState<string>('1x');
  const [isPlaying, setIsPlaying] = useState<boolean>(!isCaptureMode);
  const [effectiveSpeed, setEffectiveSpeed] = useState<number>(1);

  const logIdRef = useRef<number>(1);
  const lineSeqRef = useRef<number>(0);
  const iterationCountRef = useRef<number>(0);
  const lastLogTimeRef = useRef<number>(0);
  const prevHorizonReachedRef = useRef<boolean>(simStateRef.current.orbit.causalHorizonReached);
  const terminalLogRef = useRef<TerminalLogLine[]>([
    buildRealTerminalEntry(1, 0, 0, 'hook_wave', simStateRef.current),
  ]);
  const [terminalLines, setTerminalLines] = useState<TerminalLogLine[]>(() => terminalLogRef.current);
  const [iterationCount, setIterationCount] = useState<number>(0);

  const activeTimeScale = useMemo(
    () =>
      TIME_SCALE_PRESETS.find((p) => p.id === activeTimeScaleId) ??
      TIME_SCALE_PRESETS[0],
    [activeTimeScaleId]
  );

  // Refs keep the 60fps physics loop completely decoupled from React renders
  const isPlayingRef = useRef<boolean>(isPlaying);
  const autoPaceRef = useRef<boolean>(autoPace);
  const activeBeatRef = useRef<ScriptBeatId>(activeBeat);
  const manualSpeedRef = useRef<number>(activeTimeScale.secondsPerSecond);
  const beatElapsedRef = useRef<number>(0);
  const beat3EngagedRef = useRef<boolean>(false);
  const beat4ManualOverrideRef = useRef<boolean>(false);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    autoPaceRef.current = autoPace;
  }, [autoPace]);

  useEffect(() => {
    activeBeatRef.current = activeBeat;
  }, [activeBeat]);

  useEffect(() => {
    manualSpeedRef.current = activeTimeScale.secondsPerSecond;
  }, [activeTimeScale.secondsPerSecond]);

  const pushTerminalEntry = useCallback(
    (beat: ScriptBeatId, state: SimulationState, isHorizonEvent = false) => {
      logIdRef.current += 1;
      lineSeqRef.current += 1;
      const entry = buildRealTerminalEntry(
        logIdRef.current,
        iterationCountRef.current,
        lineSeqRef.current,
        beat,
        state,
        isHorizonEvent
      );
      const nextLogs = [...terminalLogRef.current, entry].slice(-MAX_TERMINAL_LINES);
      terminalLogRef.current = nextLogs;
      return nextLogs;
    },
    []
  );

  const resetTerminalForBeat = useCallback(
    (beat: ScriptBeatId, state: SimulationState) => {
      iterationCountRef.current = 0;
      lineSeqRef.current = 0;
      lastLogTimeRef.current = performance.now();
      prevHorizonReachedRef.current = state.orbit.causalHorizonReached;
      logIdRef.current += 1;
      const initial = [buildRealTerminalEntry(logIdRef.current, 0, 0, beat, state)];
      terminalLogRef.current = initial;
      setTerminalLines(initial);
      setIterationCount(0);
    },
    []
  );

  const commitStateNow = useCallback((next: SimulationState) => {
    simStateRef.current = next;
    setUiState(next);
  }, []);

  // Deterministic rAF physics loop mutating simStateRef at 60fps, syncing React HUD at ~13Hz / terminal at ~8.3Hz
  useEffect(() => {
    let frameId = 0;
    let lastTimestamp: number | null = null;
    let lastUiSync = 0;

    const tick = (now: number) => {
      if (isCaptureMode) {
        return;
      }
      if (lastTimestamp !== null && isPlayingRef.current) {
        const realDt = Math.min(Math.max((now - lastTimestamp) / 1000, 0), 0.05);
        if (realDt > 0) {
          beatElapsedRef.current += realDt;
          let cur = simStateRef.current;
          let forceUiSync = false;

          // Beat 3 automated choreography: hold dark core-only (-237.4 °C) 0.0s–2.5s, then flip 20 TW (1x) ON
          if (
            autoPaceRef.current &&
            activeBeatRef.current === 'human_capacity' &&
            !beat3EngagedRef.current &&
            beatElapsedRef.current >= 2.5
          ) {
            beat3EngagedRef.current = true;
            cur = setHumanPowerMultiplier(cur, 1);
            forceUiSync = true;
          }

          // Beat 4 automated choreography: hold 100% solar 0.0s–0.6s, smoothly dim 1.00 -> 0.92 over 0.6s–4.0s
          if (
            autoPaceRef.current &&
            activeBeatRef.current === 'precision_margin' &&
            !beat4ManualOverrideRef.current
          ) {
            const tBeat = beatElapsedRef.current;
            if (tBeat >= 0.6 && tBeat <= 4.0) {
              const u = smoothstep01((tBeat - 0.6) / 3.4);
              const targetSolar = 1.0 - 0.08 * u;
              cur = setSolarOutput(cur, targetSolar);
            } else if (tBeat > 4.0 && Math.abs(cur.config.solarOutput - 0.92) > 1e-6) {
              cur = setSolarOutput(cur, 0.92);
              forceUiSync = true;
            }
          }

          const speed = autoPaceRef.current
            ? cur.config.activeScenario === 'baseline' &&
              activeBeatRef.current === 'hook_wave'
              ? 1
              : computeBeatTimeScale(activeBeatRef.current, cur)
            : manualSpeedRef.current;

          const nextState = stepSimulation(cur, realDt * speed);
          iterationCountRef.current += 1;
          simStateRef.current = nextState;

          // Real live multi-stage terminal logging (instant entry on 08:19 causal break, otherwise every ~120ms)
          const justBreachedHorizon =
            !prevHorizonReachedRef.current && nextState.orbit.causalHorizonReached;
          prevHorizonReachedRef.current = nextState.orbit.causalHorizonReached;

          let terminalUpdated = false;
          if (justBreachedHorizon) {
            lastLogTimeRef.current = now;
            pushTerminalEntry(activeBeatRef.current, nextState, true);
            terminalUpdated = true;
            forceUiSync = true;
          } else if (now - lastLogTimeRef.current >= TERMINAL_LOG_INTERVAL_MS) {
            lastLogTimeRef.current = now;
            pushTerminalEntry(activeBeatRef.current, nextState, false);
            terminalUpdated = true;
          }

          if (forceUiSync || terminalUpdated || now - lastUiSync >= UI_SYNC_INTERVAL_MS) {
            lastUiSync = now;
            setUiState(nextState);
            setEffectiveSpeed(speed);
            setIterationCount(iterationCountRef.current);
            if (terminalUpdated) {
              setTerminalLines(terminalLogRef.current);
            }
          }
        }
      }
      lastTimestamp = now;
      frameId = window.requestAnimationFrame(tick);
    };

    frameId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [pushTerminalEntry]);

  const handleSelectBeat = useCallback(
    (beat: ScriptBeatId) => {
      const next = applyScriptBeat(simStateRef.current, beat);
      beatElapsedRef.current = 0;
      beat3EngagedRef.current = false;
      beat4ManualOverrideRef.current = false;
      activeBeatRef.current = beat;

      setActiveBeat(beat);
      setCameraPreset(getBeatCamera(beat));
      setAutoPace(true);
      setIsPlaying(true);
      setOverlayMode('broadcast');
      setLastVisibleOverlay('broadcast');

      const nextSpeed = computeBeatTimeScale(beat, next);
      setEffectiveSpeed(nextSpeed);
      commitStateNow(next);
      resetTerminalForBeat(beat, next);
    },
    [commitStateNow, resetTerminalForBeat]
  );

  const handleStepBeat = useCallback(
    (direction: -1 | 1) => {
      const idx = SCRIPT_BEATS.findIndex((b) => b.id === activeBeatRef.current);
      const safeIdx = idx >= 0 ? idx : 0;
      const nextIdx = (safeIdx + direction + SCRIPT_BEATS.length) % SCRIPT_BEATS.length;
      handleSelectBeat(SCRIPT_BEATS[nextIdx].id);
    },
    [handleSelectBeat]
  );

  const handleRestoreBaseline = useCallback(() => {
    const next = applyScenario(simStateRef.current, 'baseline');
    beatElapsedRef.current = 0;
    beat3EngagedRef.current = false;
    beat4ManualOverrideRef.current = false;
    activeBeatRef.current = 'hook_wave';

    setActiveBeat('hook_wave');
    setCameraPreset(1);
    setOverlayMode('broadcast');
    setLastVisibleOverlay('broadcast');
    setAutoPace(false);
    setActiveTimeScaleId('1x');
    setEffectiveSpeed(1);
    setIsPlaying(true);
    commitStateNow(next);
    resetTerminalForBeat('hook_wave', next);
  }, [commitStateNow, resetTerminalForBeat]);

  const handleReplayBeat = useCallback(() => {
    handleSelectBeat(activeBeatRef.current);
  }, [handleSelectBeat]);

  const handleSelectCamera = useCallback(
    (preset: CameraPreset) => {
      setCameraPreset(preset);
      if (preset === 4) {
        const next = applyScriptBeat(simStateRef.current, 'al_qayyum');
        beatElapsedRef.current = 0;
        beat3EngagedRef.current = false;
        beat4ManualOverrideRef.current = false;
        activeBeatRef.current = 'al_qayyum';

        setActiveBeat('al_qayyum');
        setAutoPace(true);
        setOverlayMode('broadcast');
        setLastVisibleOverlay('broadcast');
        setIsPlaying(true);
        setEffectiveSpeed(computeBeatTimeScale('al_qayyum', next));
        commitStateNow(next);
        resetTerminalForBeat('al_qayyum', next);
      }
    },
    [commitStateNow, resetTerminalForBeat]
  );

  const handleSelectTimeScale = useCallback((presetId: string) => {
    setAutoPace(false);
    setActiveTimeScaleId(presetId);
    const found = TIME_SCALE_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setEffectiveSpeed(found.secondsPerSecond);
    }
  }, []);

  const handleToggleAutoPace = useCallback(() => {
    setAutoPace((prev) => {
      const nextVal = !prev;
      if (nextVal) {
        setEffectiveSpeed(computeBeatTimeScale(activeBeatRef.current, simStateRef.current));
      } else {
        setEffectiveSpeed(manualSpeedRef.current);
      }
      return nextVal;
    });
  }, []);

  const handleChangeSolarOutput = useCallback(
    (fraction: number) => {
      beat4ManualOverrideRef.current = true;
      const next = setSolarOutput(simStateRef.current, fraction);
      commitStateNow(next);
    },
    [commitStateNow]
  );

  const handleChangeHumanPower = useCallback(
    (multiplier: number) => {
      beat3EngagedRef.current = true;
      const next = setHumanPowerMultiplier(simStateRef.current, multiplier);
      commitStateNow(next);
    },
    [commitStateNow]
  );

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  const handleSelectOverlayMode = useCallback((mode: OverlayMode) => {
    setOverlayMode(mode);
    if (mode !== 'clean') {
      setLastVisibleOverlay(mode);
    }
  }, []);

  const handleToggleOverlayClean = useCallback(() => {
    setOverlayMode((prev) => {
      if (prev === 'clean') {
        return lastVisibleOverlay;
      }
      setLastVisibleOverlay(prev);
      return 'clean';
    });
  }, [lastVisibleOverlay]);

  const handleCycleOverlayMode = useCallback(() => {
    setOverlayMode((prev) => {
      if (prev === 'broadcast') {
        setLastVisibleOverlay('minimal');
        return 'minimal';
      }
      if (prev === 'minimal') {
        return 'clean';
      }
      setLastVisibleOverlay('broadcast');
      return 'broadcast';
    });
  }, []);

  const handleToggleFullscreenCapture = useCallback(() => {
    setFullscreenCapture((prev) => !prev);
  }, []);

  // Studio keyboard shortcuts: F fullscreen, H clean/on-air, O cycle overlay, 1-4 cameras, ←/→ beats, Space play, R replay
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          (target.tagName === 'INPUT' &&
            (target as HTMLInputElement).type === 'text'))
      ) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        setIsPlaying((prev) => !prev);
        return;
      }

      if (event.key === '1') {
        handleSelectCamera(1);
        return;
      }
      if (event.key === '2') {
        handleSelectCamera(2);
        return;
      }
      if (event.key === '3') {
        handleSelectCamera(3);
        return;
      }
      if (event.key === '4') {
        handleSelectCamera(4);
        return;
      }

      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        handleToggleFullscreenCapture();
        return;
      }

      if (event.key === 'Escape') {
        setFullscreenCapture(false);
        return;
      }

      if (event.key === 'h' || event.key === 'H') {
        event.preventDefault();
        handleToggleOverlayClean();
        return;
      }

      if (event.key === 'o' || event.key === 'O') {
        event.preventDefault();
        handleCycleOverlayMode();
        return;
      }

      if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        handleReplayBeat();
        return;
      }

      if (event.key === 'ArrowRight') {
        if (target && target.tagName === 'INPUT') {
          return;
        }
        event.preventDefault();
        handleStepBeat(1);
        return;
      }

      if (event.key === 'ArrowLeft') {
        if (target && target.tagName === 'INPUT') {
          return;
        }
        event.preventDefault();
        handleStepBeat(-1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleCycleOverlayMode,
    handleReplayBeat,
    handleSelectCamera,
    handleStepBeat,
    handleToggleFullscreenCapture,
    handleToggleOverlayClean,
  ]);

  const showAlQayyumCard =
    overlayMode !== 'clean' &&
    (cameraPreset === 4 || activeBeat === 'al_qayyum');

  // Deterministic ?capture=1 driver for 24fps script-synced 16:9 video capture (zero impact on normal mode)
  const captureLogAccumRef = useRef<number>(0);
  useEffect(() => {
    if (!isCaptureMode) {
      return;
    }
    window.__SIM_CAPTURE_MODE__ = true;
    window.__SIM_CAPTURE_DT__ = 0;

    window.__SIM_CAPTURE__ = {
      setupClip: (opts: {
        beat: ScriptBeatId;
        mode?: 'beat' | 'baseline';
        cameraPreset: CameraPreset;
        overlayMode?: OverlayMode;
        preRollSimSeconds?: number;
        solarOutput?: number;
        humanPowerMultiplier?: number;
        camOffset?: CaptureCameraOffset;
      }) => {
        let next =
          opts.mode === 'baseline'
            ? applyScenario(createInitialState(), 'baseline')
            : applyScriptBeat(createInitialState(), opts.beat);
        if (typeof opts.solarOutput === 'number') {
          next = setSolarOutput(next, opts.solarOutput);
        }
        if (typeof opts.humanPowerMultiplier === 'number') {
          next = setHumanPowerMultiplier(next, opts.humanPowerMultiplier);
        }
        if (opts.preRollSimSeconds && opts.preRollSimSeconds > 0) {
          next = stepSimulation(next, opts.preRollSimSeconds);
        }
        activeBeatRef.current = opts.beat;
        beatElapsedRef.current = 0;
        captureLogAccumRef.current = 0;
        prevHorizonReachedRef.current = next.orbit.causalHorizonReached;
        simStateRef.current = next;
        window.__SIM_CAM_OFFSET__ = opts.camOffset ?? { snap: true };
        setActiveBeat(opts.beat);
        setCameraPreset(opts.cameraPreset);
        setOverlayMode(opts.overlayMode ?? 'broadcast');
        setIsPlaying(true);
        setUiState(next);
        resetTerminalForBeat(opts.beat, next);
      },
      stepFrame: (opts: {
        dtReal: number;
        simDtSeconds: number;
        triggerZeroSolar?: boolean;
        solarOutput?: number;
        humanPowerMultiplier?: number;
        camOffset?: CaptureCameraOffset;
      }) => {
        let cur = simStateRef.current;
        if (opts.triggerZeroSolar && !cur.config.zeroSolarActive) {
          cur = applyScenario(cur, 'zero_solar');
        }
        if (typeof opts.solarOutput === 'number') {
          cur = setSolarOutput(cur, opts.solarOutput);
        }
        if (typeof opts.humanPowerMultiplier === 'number') {
          cur = setHumanPowerMultiplier(cur, opts.humanPowerMultiplier);
        }
        const next = stepSimulation(cur, Math.max(0, opts.simDtSeconds));
        iterationCountRef.current += 1;
        simStateRef.current = next;
        window.__SIM_CAPTURE_DT__ = opts.dtReal;
        window.__SIM_CAM_OFFSET__ = opts.camOffset ?? null;

        const justBreached =
          !prevHorizonReachedRef.current && next.orbit.causalHorizonReached;
        prevHorizonReachedRef.current = next.orbit.causalHorizonReached;

        captureLogAccumRef.current += opts.dtReal;
        let updatedTerm = false;
        if (justBreached) {
          captureLogAccumRef.current = 0;
          pushTerminalEntry(activeBeatRef.current, next, true);
          updatedTerm = true;
        } else if (captureLogAccumRef.current >= 0.12) {
          captureLogAccumRef.current = 0;
          pushTerminalEntry(activeBeatRef.current, next, false);
          updatedTerm = true;
        }

        setUiState(next);
        setIterationCount(iterationCountRef.current);
        if (updatedTerm) {
          setTerminalLines(terminalLogRef.current);
        }
        return {
          elapsed: next.elapsedSeconds,
          causalElapsed: next.causalElapsedSeconds,
          tempC: next.climate.surfaceTempC,
          pressureAtm: next.atmosphere.pressureAtm,
          ice: next.climate.iceCoverage,
          unbound: next.orbit.causalHorizonReached,
        };
      },
      freezeDt: () => {
        window.__SIM_CAPTURE_DT__ = 0;
      },
    };

    return () => {
      window.__SIM_CAPTURE_MODE__ = false;
      window.__SIM_CAPTURE_DT__ = 0;
      window.__SIM_CAM_OFFSET__ = null;
      delete window.__SIM_CAPTURE__;
    };
  }, [isCaptureMode, pushTerminalEntry, resetTerminalForBeat]);

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0A0B0E] text-[#F4F1EA] flex">
      {/* LEFT / MAIN STAGE: Strictly 16:9 Isolated Broadcast Output Frame */}
      <main
        className={`flex-1 min-w-0 h-full flex items-center justify-center ${
          fullscreenCapture ? 'p-0 bg-[#050608]' : 'p-2.5 sm:p-3.5 bg-[#07080B]'
        }`}
        aria-label="16:9 Broadcast Recording Stage"
      >
        <div
          className={`relative overflow-hidden bg-[#050608] ${
            fullscreenCapture
              ? 'border-0'
              : 'border border-[rgba(244,241,234,0.14)]'
          }`}
          style={{
            aspectRatio: '16 / 9',
            width: fullscreenCapture
              ? 'min(100vw, calc(100vh * 16 / 9))'
              : 'min(100%, calc((100vh - 28px) * 16 / 9))',
            maxHeight: '100%',
          }}
        >
          {/* Photorealistic 3D Space Canvas (Reads simStateRef directly in useFrame — zero 60Hz React renders) */}
          <MemoSolarSystemScene
            stateRef={simStateRef}
            cameraPreset={cameraPreset}
            activeBeat={activeBeat}
            isPlaying={isPlaying}
          />

          {/* Pure Non-Interactive Single-Widget On-Air Broadcast Overlay (ZERO buttons/sliders inside 16:9!) */}
          <TelemetryHUD
            state={uiState}
            overlayMode={overlayMode}
            cameraPreset={cameraPreset}
            activeBeat={activeBeat}
            terminalLines={terminalLines}
            iterationCount={iterationCount}
            isPlaying={isPlaying}
          />

          {/* Pure Non-Interactive Arabic-Only Surah Al-Qasas (28:71) Card (Beat 5 / Camera 4) */}
          <AlQayyumOverlay visible={showAlQayyumCard} />
        </div>
      </main>

      {/* RIGHT SIDEBAR (350px FIXED): External Director & Script Console — COMPLETELY OUTSIDE 16:9 */}
      {!fullscreenCapture && (
        <ControlDeck
          simState={uiState}
          activeBeat={activeBeat}
          solarOutput={uiState.config.solarOutput}
          humanPowerMultiplier={uiState.config.humanPowerMultiplier}
          cameraPreset={cameraPreset}
          overlayMode={overlayMode}
          timeScalePresets={TIME_SCALE_PRESETS}
          activeTimeScaleId={activeTimeScaleId}
          autoPace={autoPace}
          effectiveSpeedSecondsPerSec={effectiveSpeed}
          isPlaying={isPlaying}
          onSelectBeat={handleSelectBeat}
          onStepBeat={handleStepBeat}
          onRestoreBaseline={handleRestoreBaseline}
          onReplayBeat={handleReplayBeat}
          onTogglePlay={handleTogglePlay}
          onToggleAutoPace={handleToggleAutoPace}
          onSelectTimeScale={handleSelectTimeScale}
          onChangeSolarOutput={handleChangeSolarOutput}
          onChangeHumanPower={handleChangeHumanPower}
          onSelectCamera={handleSelectCamera}
          onSelectOverlayMode={handleSelectOverlayMode}
          onToggleFullscreenCapture={handleToggleFullscreenCapture}
        />
      )}
    </div>
  );
}
