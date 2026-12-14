import React from 'react';
import type { ScriptBeatId } from '../physics';
import type { AtmosphereStatus, CameraPreset, SimulationState } from '../physics/types';

export type OverlayMode = 'broadcast' | 'minimal' | 'clean';

export interface TerminalLogLine {
  id: number;
  stepTag: string;
  stage: string;
  text: string;
  tone?: 'normal' | 'gold' | 'alert';
}

export interface TelemetryHUDProps {
  state: SimulationState;
  overlayMode: OverlayMode;
  cameraPreset: CameraPreset;
  activeBeat: ScriptBeatId;
  terminalLines: readonly TerminalLogLine[];
  iterationCount: number;
  isPlaying: boolean;
}

const SECONDS_PER_DAY = 86400;
const SECONDS_PER_YEAR = 31557600;
const BASELINE_SOLAR_TW = 121500;
const BASELINE_HUMAN_TW = 20;
const CORE_FLOOR_C = -237.45;
const HABITABLE_C = 15.0;
const THERMAL_GAP_C = HABITABLE_C - CORE_FLOOR_C; // 252.45 °C

const TERMINAL_ROW_OPACITIES = [0.42, 0.58, 0.74, 0.9, 1.0] as const;

/** Formats clock cleanly for Beat 1 (MM:SS under 1 hour) and long timescales */
export function formatBroadcastClock(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < 3600) {
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  if (s < SECONDS_PER_DAY) {
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }
  return formatElapsedTime(s);
}

export function formatElapsedTime(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < 3600) {
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  if (s < SECONDS_PER_DAY) {
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }
  if (s < SECONDS_PER_YEAR) {
    const days = s / SECONDS_PER_DAY;
    if (days < 10) {
      return `${days.toFixed(1)} Days`;
    }
    return `${Math.round(days)} Days`;
  }
  const years = s / SECONDS_PER_YEAR;
  if (years < 1.05 && years >= 0.95) {
    return '1.0 Year';
  }
  if (years < 100) {
    return `${years.toFixed(1)} Years`;
  }
  return `${Math.round(years).toLocaleString('en-US')} Years`;
}

function getPlainAirLabel(pressureAtm: number, status: AtmosphereStatus): string {
  switch (status) {
    case 'BREATHABLE':
      return `AIR: ${pressureAtm.toFixed(2)} atm`;
    case 'LIQUID AIR RAIN':
      return 'LIQUID AIR RAIN';
    case 'AIR SNOWOUT':
      return 'AIR SNOWOUT';
    case 'FROZEN VACUUM':
      return 'AIR FROZEN · 0.00 atm';
  }
}

function getAirToneClass(status: AtmosphereStatus): string {
  switch (status) {
    case 'BREATHABLE':
      return 'text-[#F4F1EA]';
    case 'LIQUID AIR RAIN':
      return 'text-[#E89B3C]';
    case 'AIR SNOWOUT':
      return 'text-[#E89B3C]';
    case 'FROZEN VACUUM':
      return 'text-[#C95B4A]';
  }
}

interface LiveSimTerminalProps {
  solverLabel: string;
  iterationCount: number;
  isPlaying: boolean;
  lines: readonly TerminalLogLine[];
  alertActive?: boolean;
}

/**
 * High-velocity 5-line multi-stage real physics solver terminal embedded inside Test 1 & Test 3 cards.
 * Fixed 5-row height prevents any vertical layout jump; upward fade-depth ramp + live cursor.
 */
const LiveSimTerminal: React.FC<LiveSimTerminalProps> = ({
  solverLabel,
  iterationCount,
  isPlaying,
  lines,
  alertActive = false,
}) => {
  const maxRows = 5;
  const visible = lines.slice(-maxRows);
  const padTop = maxRows - visible.length;
  const rows: Array<TerminalLogLine | null> = [
    ...Array<null>(padTop).fill(null),
    ...visible,
  ];
  const formattedIter = `#${String(iterationCount).padStart(5, '0')}`;

  return (
    <div
      data-live-terminal="true"
      className="bg-[#06080C] border border-[rgba(244,241,234,0.10)] px-2.5 py-2 flex flex-col gap-1"
    >
      <div className="flex items-center justify-between pb-1 border-b border-[rgba(244,241,234,0.08)]">
        <span className="font-mono text-[8.5px] tracking-[0.09em] text-[#A8A49B] uppercase whitespace-nowrap tabular-nums">
          <span className="text-[#D9A441] mr-1">&gt;</span>
          {solverLabel} ·{' '}
          <span className="text-[#F4F1EA] font-semibold">{formattedIter}</span>
        </span>
        <span className="flex items-center gap-1 font-mono text-[8px] tracking-[0.12em] text-[#A8A49B]">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isPlaying ? 'live-dot-run' : ''
            } ${
              !isPlaying
                ? 'bg-[#5F636E]'
                : alertActive
                ? 'bg-[#C95B4A]'
                : 'bg-[#D9A441]'
            }`}
          />
          {isPlaying ? 'RUN' : 'HOLD'}
        </span>
      </div>

      <div className="flex flex-col gap-[3px]">
        {rows.map((entry, idx) => {
          if (!entry) {
            return <div key={`empty-${idx}`} className="h-[14px]" aria-hidden="true" />;
          }

          const isNewest = idx === maxRows - 1;
          const rowOpacity = TERMINAL_ROW_OPACITIES[idx] ?? 1;
          const isAlert = entry.tone === 'alert';
          const isGold = entry.tone === 'gold';

          const stageColor = isAlert
            ? 'text-[#C95B4A]'
            : isGold
            ? 'text-[#E89B3C]'
            : 'text-[#D9A441]';

          return (
            <div
              key={entry.id}
              style={{ opacity: rowOpacity }}
              className="h-[14px] flex items-center gap-1.5 font-mono text-[9px] leading-none tabular-nums whitespace-nowrap overflow-hidden"
            >
              <span className="shrink-0 text-[#A8A49B]/75">[{entry.stepTag}]</span>
              <span className={`shrink-0 font-semibold w-[36px] ${stageColor}`}>
                {entry.stage}
              </span>
              <span className="text-[#F4F1EA]">{entry.text}</span>
              {isNewest && (
                <span
                  className={`ml-0.5 shrink-0 ${
                    isPlaying ? 'terminal-cursor' : ''
                  } ${isAlert ? 'text-[#C95B4A]' : 'text-[#D9A441]'}`}
                  aria-hidden="true"
                >
                  ▌
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/**
 * STRICT "MAX ONE WIDGET PER TEST" On-Air Broadcast Overlay inside the 16:9 stage.
 * Zero buttons, zero sliders, zero top-center title banner; leaves >85% of the 16:9 frame open.
 */
export const TelemetryHUD: React.FC<TelemetryHUDProps> = ({
  state,
  overlayMode,
  cameraPreset,
  activeBeat,
  terminalLines,
  iterationCount,
  isPlaying,
}) => {
  // Clean plate OR Beat 5 / Camera 4 (Al-Qayyum Mode shows strictly ONLY the Arabic 28:71 verse widget)
  if (overlayMode === 'clean' || activeBeat === 'al_qayyum' || cameraPreset === 4) {
    return null;
  }

  const { elapsedSeconds, causalElapsedSeconds, config, orbit, climate, atmosphere } = state;

  const formattedTempC = `${climate.surfaceTempC >= 0 ? '+' : ''}${climate.surfaceTempC.toFixed(1)} °C`;
  const freezeTempColorClass =
    climate.surfaceTempC <= -100
      ? 'text-[#C95B4A]'
      : climate.surfaceTempC < 0
      ? 'text-[#9AD5F5]'
      : 'text-[#F4F1EA]';

  // MINIMAL MODE: Single compact top-left readout
  if (overlayMode === 'minimal') {
    return (
      <div
        className="pointer-events-none absolute inset-0 z-20"
        aria-label="Minimal Broadcast Readout"
      >
        <section
          data-broadcast-widget="minimal"
          className="absolute top-4 left-4 bg-[rgba(14,17,24,0.82)] backdrop-blur-md border border-[rgba(244,241,234,0.14)] border-t-2 border-t-[#D9A441] px-4 py-2.5 flex items-center gap-4"
        >
          <span className="font-mono text-[17px] font-semibold tabular-nums text-[#F4F1EA]">
            {formatBroadcastClock(elapsedSeconds)}
          </span>
          <span className="h-4 w-px bg-[rgba(244,241,234,0.16)]" />
          <span className={`font-mono text-[17px] font-semibold tabular-nums ${freezeTempColorClass}`}>
            {formattedTempC}
          </span>
          <span className="h-4 w-px bg-[rgba(244,241,234,0.16)]" />
          <span className={`font-mono text-[13px] font-semibold tabular-nums ${getAirToneClass(atmosphere.status)}`}>
            {atmosphere.pressureAtm.toFixed(2)} atm
          </span>
        </section>
      </div>
    );
  }

  // =========================================================================
  // BROADCAST MODE — STRICTLY ONE (1) WIDGET PER BEAT
  // =========================================================================

  // BEAT 1 (hook_wave — Test 1: Zero Solar Flux 08:19): ONE compact top-left widget + 5-line multi-stage terminal
  if (activeBeat === 'hook_wave') {
    const wavePct = Math.min(100, Math.max(0, orbit.causalProgress * 100));
    const isLost = config.zeroSolarActive && orbit.causalHorizonReached;
    const isGhost = config.zeroSolarActive && !orbit.causalHorizonReached;
    const displayClock = config.zeroSolarActive
      ? formatBroadcastClock(causalElapsedSeconds)
      : formatBroadcastClock(elapsedSeconds);

    return (
      <div className="pointer-events-none absolute inset-0 z-20" aria-label="Beat 1 Broadcast Widget">
        <section
          data-broadcast-widget="beat1"
          className="absolute top-4 left-4 w-[348px] bg-[rgba(14,17,24,0.82)] backdrop-blur-md border border-[rgba(244,241,234,0.14)] border-t-2 border-t-[#D9A441] px-4 py-3.5 flex flex-col gap-2.5"
        >
          {/* Big Bold Clock + Wave Progress */}
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold leading-none tabular-nums tracking-[-0.02em] text-[#F4F1EA]">
              {displayClock}
            </span>
            <span
              className={`font-mono text-[11px] font-semibold tabular-nums tracking-[0.08em] ${
                isLost ? 'text-[#C95B4A]' : isGhost ? 'text-[#D9A441]' : 'text-[#A8A49B]'
              }`}
            >
              {isLost
                ? '08:19 REACHED'
                : isGhost
                ? `WAVE ${wavePct.toFixed(0)}%`
                : 'SOLAR 100%'}
            </span>
          </div>

          {/* Crisp Slim Gold Progress Bar */}
          <div className="h-[4px] w-full bg-[#0A0B0E] border border-[rgba(244,241,234,0.12)] overflow-hidden">
            <div
              className="h-full"
              style={{
                width: `${config.zeroSolarActive ? wavePct : 100}%`,
                backgroundColor: isLost ? '#C95B4A' : '#D9A441',
              }}
            />
          </div>

          {/* Plain-English Status Pill */}
          <div
            className={`px-2.5 py-1.5 border font-mono text-[11px] font-semibold tracking-[0.09em] uppercase text-center ${
              isLost
                ? 'border-[#C95B4A]/85 bg-[#C95B4A]/18 text-[#F4F1EA]'
                : isGhost
                ? 'border-[#D9A441]/75 bg-[#D9A441]/12 text-[#D9A441]'
                : 'border-[rgba(244,241,234,0.16)] bg-[#1C202B]/80 text-[#F4F1EA]'
            }`}
          >
            {isLost
              ? 'GRAVITY & LIGHT LOST · 30 KM/S'
              : isGhost
              ? 'ORBITING A GHOST'
              : 'HELICAL ORBIT · 1.00 AU'}
          </div>

          {/* Real 5-Line Multi-Stage Live Physics Solver Terminal */}
          <LiveSimTerminal
            solverLabel="VERLET"
            iterationCount={iterationCount}
            isPlaying={isPlaying}
            lines={terminalLines}
            alertActive={isLost}
          />
        </section>
      </div>
    );
  }

  // BEAT 2 (freeze_out — Test 1B: Planetary Freeze-Out): ONE compact top-left widget + 5-line multi-stage terminal
  if (activeBeat === 'freeze_out') {
    const airLabel = getPlainAirLabel(atmosphere.pressureAtm, atmosphere.status);
    const airTone = getAirToneClass(atmosphere.status);
    const isFrozenVacuum = atmosphere.status === 'FROZEN VACUUM';

    return (
      <div className="pointer-events-none absolute inset-0 z-20" aria-label="Beat 2 Broadcast Widget">
        <section
          data-broadcast-widget="beat2"
          className="absolute top-4 left-4 w-[348px] bg-[rgba(14,17,24,0.82)] backdrop-blur-md border border-[rgba(244,241,234,0.14)] border-t-2 border-t-[#D9A441] px-4 py-3.5 flex flex-col gap-2.5"
        >
          {/* Big Bold Temperature */}
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`font-mono text-3xl font-semibold leading-none tabular-nums tracking-[-0.02em] ${freezeTempColorClass}`}
            >
              {formattedTempC}
            </span>
            <span className="font-mono text-[12px] font-medium tabular-nums text-[#A8A49B]">
              {climate.surfaceTempK.toFixed(0)} K
            </span>
          </div>

          {/* Clean 2-Item Row: Elapsed Time + Plain-English Air Status */}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <span className="font-mono text-[13px] font-semibold tabular-nums text-[#F4F1EA]">
              {formatElapsedTime(elapsedSeconds)}
            </span>
            <span
              className={`font-mono text-[11px] font-semibold tracking-[0.06em] uppercase tabular-nums ${airTone}`}
            >
              {airLabel}
            </span>
          </div>

          {/* Real 5-Line Multi-Stage Live Physics Solver Terminal */}
          <LiveSimTerminal
            solverLabel="RK4"
            iterationCount={iterationCount}
            isPlaying={isPlaying}
            lines={terminalLines}
            alertActive={isFrozenVacuum}
          />
        </section>
      </div>
    );
  }

  // BEAT 3 (human_capacity — Test 2: Human Capacity 20 TW): ONE clean bottom-center widget ONLY (untouched)
  if (activeBeat === 'human_capacity') {
    const humanMult = config.humanPowerMultiplier;
    const humanActive = humanMult >= 1;
    const displayedHumanTW = Math.max(BASELINE_HUMAN_TW, Math.round(climate.humanPowerTW));
    const humanPctStr =
      humanMult <= 1
        ? '0.016%'
        : `${((displayedHumanTW / BASELINE_SOLAR_TW) * 100).toFixed(3)}%`;
    const deltaC = Math.max(0, climate.surfaceTempC - CORE_FLOOR_C);
    const gapPct = Math.max(0, Math.min(100, (deltaC / THERMAL_GAP_C) * 100));
    const humanFluxWm2 = (0.039211 * Math.max(0, humanMult)).toFixed(3);

    return (
      <div className="pointer-events-none absolute inset-0 z-20" aria-label="Beat 3 Broadcast Widget">
        <section
          data-broadcast-widget="beat3"
          className="absolute bottom-4 left-1/2 -translate-x-1/2 w-[min(660px,calc(100%-2.5rem))] bg-[rgba(14,17,24,0.84)] backdrop-blur-md border border-[rgba(244,241,234,0.14)] border-t-2 border-t-[#D9A441] px-5 py-3.5 flex flex-col gap-2.5"
        >
          {/* Plain-English State + Bold Temp + Gold Delta Badge */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  humanActive ? 'bg-[#E89B3C]' : 'bg-[#C95B4A]'
                }`}
              />
              <span
                className={`font-mono text-[13px] font-semibold tracking-[0.08em] uppercase ${
                  humanActive ? 'text-[#E89B3C]' : 'text-[#F4F1EA]'
                }`}
              >
                {humanActive
                  ? `ALL HUMAN ENERGY ON · ${displayedHumanTW.toLocaleString('en-US')} TW`
                  : 'EARTH CORE ONLY (-237.4 °C)'}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[20px] font-semibold leading-none tabular-nums text-[#F4F1EA]">
                {formattedTempC}
              </span>
              {humanActive && (
                <span className="font-mono text-[12px] font-semibold tabular-nums px-2.5 py-1 border border-[#D9A441] bg-[#D9A441]/18 text-[#D9A441] whitespace-nowrap">
                  +{deltaC.toFixed(1)} °C ONLY
                </span>
              )}
            </div>
          </div>

          {/* Clean Visual Proportion Track (-237.4 °C -> +15 °C Habitable) */}
          <div className="flex flex-col gap-1.5">
            <div className="relative h-3 w-full bg-[#0A0B0E] border border-[rgba(244,241,234,0.18)] overflow-hidden">
              <div className="absolute right-0 top-0 bottom-0 w-[2px] bg-[#D9A441]" />
              <div
                className="h-full bg-[#E89B3C]"
                style={{
                  width: deltaC > 0.05 ? `max(4px, ${gapPct.toFixed(3)}%)` : '0%',
                }}
              />
            </div>

            <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums">
              <span className="text-[#C95B4A]">-237.4 °C</span>
              <span className="text-[#A8A49B]">
                {humanActive
                  ? `${displayedHumanTW.toLocaleString('en-US')} TW vs 121,500 TW Sunlight (${humanPctStr})`
                  : '20 TW vs 121,500 TW Sunlight (0.016%)'}
              </span>
              <span className="text-[#D9A441]">+15 °C Habitable</span>
            </div>
          </div>

          {/* Quiet Live-Code Micro-Line */}
          <div className="pt-1 border-t border-[rgba(244,241,234,0.08)] font-mono text-[9.5px] tabular-nums tracking-[0.04em] text-[#A8A49B]/85 flex items-center justify-between">
            <span>SIM: STEFAN-BOLTZMANN · +{humanFluxWm2} W/m²</span>
            <span>{humanActive ? `${gapPct.toFixed(1)}% OF HABITABLE GAP` : 'GEOTHERMAL 47 TW'}</span>
          </div>
        </section>
      </div>
    );
  }

  // BEAT 4 (precision_margin — Test 3: -8% Precision Margin 92%):
  // Top-Left card matching Test 1's EXACT Obsidian Gold architecture + 5-line multi-stage live RK4 terminal!
  const solarPctExact = config.solarOutput * 100;
  const solarDropInt = Math.round(solarPctExact - 100);
  const solarGaugeFillPct = Math.max(0, Math.min(100, ((solarPctExact - 85) / 15) * 100));
  const cliffMarkerPct = ((92 - 85) / 15) * 100;
  const icePct = Math.max(0, Math.min(100, climate.iceCoverage * 100));

  const isSnowballLocked = icePct >= 98;
  const isDimming = solarPctExact > 92.4;

  const statusPillText = isSnowballLocked
    ? 'SNOWBALL LOCKED · -50.2 °C'
    : isDimming
    ? `DIMMING SOLAR · ${solarDropInt <= -1 ? `${solarDropInt}%` : '100% → 92%'}`
    : 'ICE MIRROR FEEDBACK';

  const statusPillClasses = isSnowballLocked
    ? 'border-[#C95B4A]/85 bg-[#C95B4A]/18 text-[#F4F1EA]'
    : isDimming
    ? 'border-[#E89B3C]/80 bg-[#E89B3C]/14 text-[#E89B3C]'
    : 'border-[#D9A441]/75 bg-[#D9A441]/12 text-[#D9A441]';

  return (
    <div className="pointer-events-none absolute inset-0 z-20" aria-label="Beat 4 Broadcast Widget">
      <section
        data-broadcast-widget="beat4"
        className="absolute top-4 left-4 w-[348px] bg-[rgba(14,17,24,0.82)] backdrop-blur-md border border-[rgba(244,241,234,0.14)] border-t-2 border-t-[#D9A441] px-4 py-3.5 flex flex-col gap-2.5"
      >
        {/* Top Row: Big Bold Temp + Live Solar 100% -> 92% (-8%) Readout */}
        <div className="flex items-baseline justify-between gap-2">
          <span
            className={`font-mono text-3xl font-semibold leading-none tabular-nums tracking-[-0.02em] ${freezeTempColorClass}`}
          >
            {formattedTempC}
          </span>
          <span className="font-mono text-[11px] font-semibold tabular-nums tracking-[0.06em] text-[#D9A441] whitespace-nowrap">
            SOLAR {solarPctExact.toFixed(0)}%{' '}
            <span className={solarDropInt < 0 ? 'text-[#E89B3C]' : 'text-[#A8A49B]'}>
              ({solarDropInt < 0 ? `${solarDropInt}%` : '0%'})
            </span>
          </span>
        </div>

        {/* Middle Dual Slim Gauges: SUNLIGHT 100% -> 92% & ICE MIRROR 0% -> 100% */}
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between font-mono text-[9px] tabular-nums tracking-[0.06em]">
              <span className="text-[#A8A49B]">SUNLIGHT · 92% CLIFF</span>
              <span className="text-[#D9A441] font-semibold">{solarPctExact.toFixed(1)}%</span>
            </div>
            <div className="relative h-[4px] w-full bg-[#0A0B0E] border border-[rgba(244,241,234,0.12)]">
              <div
                className="h-full"
                style={{
                  width: `${solarGaugeFillPct.toFixed(2)}%`,
                  backgroundColor: solarPctExact <= 92.5 ? '#E89B3C' : '#D9A441',
                }}
              />
              <div
                className="absolute top-[-2px] bottom-[-2px] w-[2px] bg-[#C95B4A]"
                style={{ left: `${cliffMarkerPct.toFixed(2)}%` }}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between font-mono text-[9px] tabular-nums tracking-[0.06em]">
              <span className="text-[#A8A49B]">ICE MIRROR · α {climate.albedo.toFixed(2)}</span>
              <span className="text-[#F4F1EA] font-semibold">{icePct.toFixed(0)}%</span>
            </div>
            <div className="h-[4px] w-full bg-[#0A0B0E] border border-[rgba(244,241,234,0.12)] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#D9A441] to-[#F4F1EA]"
                style={{ width: `${icePct.toFixed(1)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Crisp Bordered Status Pill (Identical to Beat 1) */}
        <div
          className={`px-2.5 py-1.5 border font-mono text-[11px] font-semibold tracking-[0.09em] uppercase text-center ${statusPillClasses}`}
        >
          {statusPillText}
        </div>

        {/* Real 5-Line Multi-Stage Live Physics Solver Terminal */}
        <LiveSimTerminal
          solverLabel="RK4"
          iterationCount={iterationCount}
          isPlaying={isPlaying}
          lines={terminalLines}
          alertActive={isSnowballLocked}
        />
      </section>
    </div>
  );
};
