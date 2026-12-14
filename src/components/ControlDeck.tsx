import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { ScriptBeatId } from '../physics';
import type { CameraPreset, SimulationState, TimeScalePreset } from '../physics/types';
import { formatElapsedTime, type OverlayMode } from './TelemetryHUD';

export interface ScriptBeatDefinition {
  id: ScriptBeatId;
  shortNum: string;
  label: string;
  timestamp: string;
  camera: CameraPreset;
  spokenCue: string;
  visualNote: string;
  accent: 'gold' | 'amber' | 'vermilion';
}

export const SCRIPT_BEATS: readonly ScriptBeatDefinition[] = [
  {
    id: 'hook_wave',
    shortNum: '01',
    label: 'BEAT 1 · TEST 1: ZERO SOLAR FLUX (8m 19s)',
    timestamp: '0:00–1:05',
    camera: 1,
    spokenCue:
      '"Neither light nor gravity is instant—taking eight minutes and nineteen seconds. For five hundred seconds, we orbit a ghost... Boom. Gravity breaks. Earth shoots into deep space at thirty kilometers a second."',
    visualNote:
      'Cam 1 Orbital · Massive Sun moves through space while Earth traces a 3D helix; Sun dissolves over 2.2s, wave hits at 08:19, Earth peels straight off into deep space.',
    accent: 'vermilion',
  },
  {
    id: 'freeze_out',
    shortNum: '02',
    label: 'BEAT 2 · TEST 1B: PLANETARY FREEZE-OUT',
    timestamp: '1:05–1:30',
    camera: 2,
    spokenCue:
      '"In weeks, plants die. By year one, oceans lock under ice at minus seventy Celsius. Over centuries, temperatures crash past minus two hundred—and the air in your lungs freezes and falls as snow. Atmospheric pressure hits zero."',
    visualNote:
      'Cam 2 Hero Earth · Auto-paced logarithmic freeze: Weeks -> Year 1 (-70°C) -> Centuries (-237.4°C & air frozen at 0.00 atm).',
    accent: 'vermilion',
  },
  {
    id: 'human_capacity',
    shortNum: '03',
    label: 'BEAT 3 · TEST 2: HUMAN CAPACITY (20 TW)',
    timestamp: '1:30–1:50',
    camera: 2,
    spokenCue:
      '"Earth’s hot core alone holds the frozen surface at minus two hundred thirty-seven Celsius. Even if we kept 100% of all human energy running—twenty terawatts—minus two hundred thirty-four. Barely three degrees."',
    visualNote:
      'Cam 2 Hero Earth · Holds dark core-only (-237.4°C) for 2.5s, then ignites 20 TW amber thermal hubs & glides to -234.1°C (+3.3°C only).',
    accent: 'amber',
  },
  {
    id: 'precision_margin',
    shortNum: '04',
    label: 'BEAT 4 · TEST 3: -8% PRECISION MARGIN (92%)',
    timestamp: '1:50–2:20',
    camera: 3,
    spokenCue:
      '"Reset the Sun. Don’t turn it off. Just dim it eight percent. Polar ice spreads... bouncing sunlight back into space—until the whole planet locks into a permanent snowball at minus fifty Celsius."',
    visualNote:
      'Cam 3 Precision Dial · Smoothly dims 100% -> 92% over 3.4s, then sweeps polar ice & bouncing mirror rays slowly (~20s) to -50.2°C Snowball.',
    accent: 'amber',
  },
  {
    id: 'al_qayyum',
    shortNum: '05',
    label: 'BEAT 5 · AL-QAYYUM RESTORATION (KEY 4)',
    timestamp: '2:20–3:30',
    camera: 4,
    spokenCue:
      '"That is Al-Qayyum: the Sustainer actively holding every second of your life together... If the One holding that star steady sustained every breath you took today, you were never carrying life alone."',
    visualNote:
      'Cam 4 Al-Qayyum · Restores 100% solar output, melts global ice over ~5s, blooms blue Rayleigh rim + large Arabic Surah Al-Qasas (28:71) verse card.',
    accent: 'gold',
  },
] as const;

export interface ControlDeckProps {
  simState: SimulationState;
  activeBeat: ScriptBeatId;
  solarOutput: number;
  humanPowerMultiplier: number;
  cameraPreset: CameraPreset;
  overlayMode: OverlayMode;
  timeScalePresets: readonly TimeScalePreset[];
  activeTimeScaleId: string;
  autoPace: boolean;
  effectiveSpeedSecondsPerSec: number;
  isPlaying: boolean;
  onSelectBeat: (beat: ScriptBeatId) => void;
  onStepBeat: (direction: -1 | 1) => void;
  onRestoreBaseline: () => void;
  onReplayBeat: () => void;
  onTogglePlay: () => void;
  onToggleAutoPace: () => void;
  onSelectTimeScale: (presetId: string) => void;
  onChangeSolarOutput: (fraction: number) => void;
  onChangeHumanPower: (multiplier: number) => void;
  onSelectCamera: (preset: CameraPreset) => void;
  onSelectOverlayMode: (mode: OverlayMode) => void;
  onToggleFullscreenCapture: () => void;
}

const HUMAN_POWER_OPTIONS: readonly number[] = [0, 1, 10, 100];
const BASELINE_SOLAR_TW = 121500;
const BASELINE_HUMAN_TW = 20;

const CAMERA_OPTIONS: ReadonlyArray<{ id: CameraPreset; label: string }> = [
  { id: 1, label: '1 Orbital' },
  { id: 2, label: '2 Hero' },
  { id: 3, label: '3 Dial' },
  { id: 4, label: '4 Qayyum' },
];

const OVERLAY_OPTIONS: ReadonlyArray<{ id: OverlayMode; label: string }> = [
  { id: 'broadcast', label: 'BROADCAST' },
  { id: 'minimal', label: 'MINIMAL' },
  { id: 'clean', label: 'CLEAN' },
];

function formatAutoSpeed(sps: number): string {
  if (sps < 120) {
    return `${Math.round(sps)}x`;
  }
  if (sps < 86400) {
    return `${(sps / 3600).toFixed(1)} Hr/s`;
  }
  if (sps < 31557600 * 0.1) {
    return `${(sps / 86400).toFixed(1)} d/s`;
  }
  const yps = sps / 31557600;
  if (yps < 10) {
    return `${yps.toFixed(1)} Yr/s`;
  }
  return `${Math.round(yps).toLocaleString('en-US')} Yr/s`;
}

/**
 * External 350px Director & Script Console situated COMPLETELY OUTSIDE the 16:9
 * Broadcast Output Stage. Houses all interactive controls + full live engineering telemetry.
 */
export const ControlDeck: React.FC<ControlDeckProps> = ({
  simState,
  activeBeat,
  solarOutput,
  humanPowerMultiplier,
  cameraPreset,
  overlayMode,
  timeScalePresets,
  activeTimeScaleId,
  autoPace,
  effectiveSpeedSecondsPerSec,
  isPlaying,
  onSelectBeat,
  onStepBeat,
  onRestoreBaseline,
  onReplayBeat,
  onTogglePlay,
  onToggleAutoPace,
  onSelectTimeScale,
  onChangeSolarOutput,
  onChangeHumanPower,
  onSelectCamera,
  onSelectOverlayMode,
  onToggleFullscreenCapture,
}) => {
  const currentBeat =
    SCRIPT_BEATS.find((b) => b.id === activeBeat) ?? SCRIPT_BEATS[0];
  const solarPct = Math.round(solarOutput * 100);

  const { elapsedSeconds, climate, atmosphere } = simState;
  const displayedHumanTW =
    humanPowerMultiplier > 1 ? Math.round(climate.humanPowerTW) : BASELINE_HUMAN_TW;
  const humanPctFormatted =
    humanPowerMultiplier <= 1
      ? '0.016%'
      : `${((displayedHumanTW / BASELINE_SOLAR_TW) * 100).toFixed(3)}%`;
  const solarLiveFraction = Math.max(0, Math.min(1, climate.effectiveSolarFraction));
  const activeHumanBarPct =
    humanPowerMultiplier === 0
      ? (BASELINE_HUMAN_TW / BASELINE_SOLAR_TW) * 100
      : (Math.max(BASELINE_HUMAN_TW, climate.humanPowerTW) / BASELINE_SOLAR_TW) * 100;

  return (
    <aside
      className="w-[350px] shrink-0 h-full bg-[#0F1117] border-l border-[rgba(244,241,234,0.12)] flex flex-col overflow-hidden"
      aria-label="External Director & Script Console"
    >
      {/* Top Studio Header */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-[rgba(244,241,234,0.12)] bg-[#13161E] flex items-center justify-between gap-2">
        <div className="flex flex-col">
          <div className="flex items-baseline gap-2">
            <span className="font-serif font-semibold not-italic text-[14px] tracking-[0.06em] text-[#D9A441]">
              AL-QAYYUM
            </span>
            <span className="font-mono text-[10px] tracking-[0.14em] text-[#A8A49B]">
              DIRECTOR STUDIO
            </span>
          </div>
          <span className="font-mono text-[9px] tracking-[0.08em] text-[#5F636E]">
            EXTERNAL CONSOLE · 16:9 STAGE ISOLATED
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleFullscreenCapture}
          className="px-2 py-1 border border-[#D9A441]/70 bg-[#1C202B] hover:bg-[#D9A441] hover:text-[#0A0B0E] text-[#D9A441] font-mono text-[9.5px] font-semibold tracking-[0.08em] flex items-center gap-1 transition-colors"
          title="Fullscreen 16:9 Capture Mode (F)"
        >
          <Maximize2 className="w-3 h-3" />
          <span>16:9 (F)</span>
        </button>
      </div>

      {/* Scrollable Console Body */}
      <div className="flex-1 overflow-y-auto director-scroll px-3.5 py-3 flex flex-col gap-3">
        {/* Section 1: Focused 5-Beat YouTube Script Sequencer */}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9.5px] font-semibold tracking-[0.14em] text-[#A8A49B] uppercase">
              YOUTUBE SCRIPT SEQUENCER
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onStepBeat(-1)}
                className="h-5 w-5 flex items-center justify-center border border-[rgba(244,241,234,0.14)] bg-[#13161E] hover:border-[#D9A441] text-[#A8A49B] hover:text-[#F4F1EA]"
                title="Previous Beat (←)"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onStepBeat(1)}
                className="h-5 w-5 flex items-center justify-center border border-[rgba(244,241,234,0.14)] bg-[#13161E] hover:border-[#D9A441] text-[#A8A49B] hover:text-[#F4F1EA]"
                title="Next Beat (→)"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            {SCRIPT_BEATS.map((beat) => {
              const isActive = beat.id === activeBeat;
              let activeClasses =
                'bg-[#1C202B] border-[#D9A441] text-[#D9A441]';
              if (beat.accent === 'vermilion') {
                activeClasses =
                  'bg-[#C95B4A]/18 border-[#C95B4A] text-[#F4F1EA]';
              } else if (beat.accent === 'amber') {
                activeClasses =
                  'bg-[#E89B3C]/16 border-[#E89B3C] text-[#F4F1EA]';
              }

              return (
                <button
                  key={beat.id}
                  type="button"
                  onClick={() => onSelectBeat(beat.id)}
                  className={`w-full px-2.5 py-1.5 border text-left font-mono text-[10px] font-medium tracking-[0.03em] transition-colors flex items-center justify-between gap-2 ${
                    isActive
                      ? activeClasses
                      : 'bg-[#13161E]/80 border-[rgba(244,241,234,0.12)] text-[#F4F1EA]/85 hover:bg-[#1C202B] hover:border-[#D9A441]/50'
                  }`}
                >
                  <span className="truncate">{beat.label}</span>
                  <span className="shrink-0 text-[9px] text-[#A8A49B] tabular-nums">
                    {beat.timestamp}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={onRestoreBaseline}
              className="mt-0.5 w-full px-2.5 py-1.5 border border-[#D9A441]/45 bg-[#13161E] hover:bg-[#1C202B] hover:border-[#D9A441] text-left font-mono text-[10px] font-semibold tracking-[0.04em] text-[#D9A441] transition-colors"
            >
              RESTORE: AL-QAYYUM BASELINE (100%)
            </button>
          </div>
        </section>

        {/* Section 2: Compact Live Engineering Telemetry Strip (OUTSIDE 16:9) */}
        <section
          className="bg-[#13161E] border border-[rgba(244,241,234,0.12)] px-3 py-2 flex flex-col gap-2"
          aria-label="Director Live Engineering Telemetry"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] font-semibold tracking-[0.14em] text-[#A8A49B] uppercase">
              LIVE TELEMETRY (OFF-AIR)
            </span>
            <span className="font-mono text-[9px] tabular-nums text-[#D9A441]">
              {formatElapsedTime(elapsedSeconds)}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums">
            <div className="bg-[#0A0B0E]/85 border border-[rgba(244,241,234,0.08)] px-2 py-1">
              <div className="text-[8px] text-[#5F636E]">TEMP</div>
              <div className="text-[11px] font-semibold text-[#F4F1EA]">
                {climate.surfaceTempC >= 0 ? '+' : ''}
                {climate.surfaceTempC.toFixed(1)}°C
              </div>
            </div>
            <div className="bg-[#0A0B0E]/85 border border-[rgba(244,241,234,0.08)] px-2 py-1">
              <div className="text-[8px] text-[#5F636E]">PRESSURE</div>
              <div className="text-[11px] font-semibold text-[#F4F1EA]">
                {atmosphere.pressureAtm.toFixed(2)} atm
              </div>
            </div>
            <div className="bg-[#0A0B0E]/85 border border-[rgba(244,241,234,0.08)] px-2 py-1">
              <div className="text-[8px] text-[#5F636E]">ICE / α</div>
              <div className="text-[11px] font-semibold text-[#F4F1EA]">
                {(climate.iceCoverage * 100).toFixed(0)}% · {climate.albedo.toFixed(2)}
              </div>
            </div>
          </div>

          {/* 121,500 TW vs 20 TW Engineering Reference */}
          <div className="flex flex-col gap-1 pt-0.5 border-t border-[rgba(244,241,234,0.08)]">
            <div className="flex items-center justify-between font-mono text-[8.5px] tabular-nums">
              <span className="text-[#A8A49B]">SOLAR ABSORBED</span>
              <span className="text-[#D9A441] font-semibold">121,500 TW</span>
            </div>
            <div className="h-1.5 w-full bg-[#0A0B0E] overflow-hidden">
              <div
                className="h-full bg-[#D9A441]"
                style={{ width: `${solarLiveFraction * 100}%` }}
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[8.5px] tabular-nums">
              <span className="text-[#A8A49B]">ALL HUMAN CAPACITY</span>
              <span className="text-[#E89B3C] font-semibold">
                {displayedHumanTW.toLocaleString('en-US')} TW ({humanPctFormatted})
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#0A0B0E] overflow-hidden">
              <div
                className="h-full"
                style={{
                  width: `max(2px, ${Math.min(100, activeHumanBarPct).toFixed(4)}%)`,
                  backgroundColor: humanPowerMultiplier > 0 ? '#E89B3C' : '#C95B4A',
                }}
              />
            </div>
          </div>
        </section>

        {/* Section 3: Live Script Cue Box (OUTSIDE 16:9) */}
        <section className="bg-[#13161E] border border-[rgba(244,241,234,0.14)] border-t-2 border-t-[#D9A441] px-3 py-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9.5px] font-semibold tracking-[0.14em] text-[#D9A441] uppercase">
              LIVE SCRIPT CUE · BEAT {currentBeat.shortNum}
            </span>
            <span className="font-mono text-[9px] tabular-nums text-[#A8A49B]">
              {currentBeat.timestamp}
            </span>
          </div>
          <p className="font-sans text-[11px] leading-[1.45] text-[#F4F1EA]">
            {currentBeat.spokenCue}
          </p>
          <p className="font-mono text-[9px] leading-[1.38] text-[#A8A49B] border-t border-[rgba(244,241,234,0.08)] pt-1.5">
            {currentBeat.visualNote}
          </p>
        </section>

        {/* Section 4: Playback, Auto-Pace & Time Scrubber */}
        <section className="flex flex-col gap-2 border-t border-[rgba(244,241,234,0.10)] pt-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9.5px] font-semibold tracking-[0.14em] text-[#A8A49B] uppercase">
              TIME &amp; PLAYBACK
            </span>
            <span className="font-mono text-[9.5px] tabular-nums text-[#D9A441]">
              {autoPace
                ? `AUTO · ${formatAutoSpeed(effectiveSpeedSecondsPerSec)}`
                : `MANUAL · ${activeTimeScaleId}`}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={onTogglePlay}
              className="h-7 px-2 flex items-center justify-center gap-1 border border-[rgba(244,241,234,0.16)] bg-[#1C202B] hover:border-[#D9A441] text-[#F4F1EA] font-mono text-[9.5px] tracking-[0.06em]"
              title="Play / Pause (Space)"
            >
              {isPlaying ? (
                <Pause className="w-3 h-3 text-[#D9A441]" />
              ) : (
                <Play className="w-3 h-3 text-[#D9A441]" />
              )}
              <span>{isPlaying ? 'PAUSE' : 'PLAY'}</span>
            </button>

            <button
              type="button"
              onClick={onReplayBeat}
              className="h-7 px-2 flex items-center justify-center gap-1 border border-[rgba(244,241,234,0.16)] bg-[#13161E] hover:bg-[#1C202B] hover:border-[#D9A441] text-[#F4F1EA] font-mono text-[9.5px] tracking-[0.06em]"
              title="Replay Active Beat (R)"
            >
              <RotateCcw className="w-3 h-3 text-[#D9A441]" />
              <span>REPLAY (R)</span>
            </button>

            <button
              type="button"
              onClick={onToggleAutoPace}
              className={`h-7 px-2 border font-mono text-[9.5px] font-semibold tracking-[0.06em] transition-colors ${
                autoPace
                  ? 'border-[#D9A441] bg-[#D9A441] text-[#0A0B0E]'
                  : 'border-[rgba(244,241,234,0.16)] bg-[#13161E] text-[#A8A49B] hover:text-[#F4F1EA]'
              }`}
              title="Toggle Script Auto-Pacing vs Manual Time Scrubber"
            >
              AUTO {autoPace ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Logarithmic Time Scrubber */}
          <div className="grid grid-cols-3 border border-[rgba(244,241,234,0.14)] bg-[#0A0B0E]">
            {timeScalePresets.map((preset) => {
              const active = !autoPace && preset.id === activeTimeScaleId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectTimeScale(preset.id)}
                  title={preset.sublabel}
                  className={`h-7 font-mono text-[9.5px] tabular-nums border-r border-b border-[rgba(244,241,234,0.10)] transition-colors ${
                    active
                      ? 'bg-[#D9A441] text-[#0A0B0E] font-semibold'
                      : 'text-[#A8A49B] hover:text-[#F4F1EA] hover:bg-[#1C202B]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 5: Manual Physics Overrides */}
        <section className="flex flex-col gap-2 border-t border-[rgba(244,241,234,0.10)] pt-2.5">
          <span className="font-mono text-[9.5px] font-semibold tracking-[0.14em] text-[#A8A49B] uppercase">
            MANUAL PHYSICS OVERRIDES
          </span>

          {/* Solar Output Slider */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label
                htmlFor="director-solar-slider"
                className="font-mono text-[9.5px] tracking-[0.08em] text-[#A8A49B]"
              >
                SOLAR OUTPUT (0%–100%)
              </label>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-[#D9A441]">
                {solarPct}%
              </span>
            </div>
            <input
              id="director-solar-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={solarPct}
              onChange={(e) => onChangeSolarOutput(Number(e.target.value) / 100)}
              className="editorial-slider w-full"
            />
          </div>

          {/* Human Capacity Pills */}
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[9.5px] tracking-[0.08em] text-[#A8A49B]">
              HUMAN CAPACITY (1x = 20 TW)
            </span>
            <div className="grid grid-cols-4 border border-[rgba(244,241,234,0.14)] bg-[#0A0B0E]">
              {HUMAN_POWER_OPTIONS.map((mult) => {
                const active = humanPowerMultiplier === mult;
                return (
                  <button
                    key={mult}
                    type="button"
                    onClick={() => onChangeHumanPower(mult)}
                    className={`h-7 font-mono text-[10px] tabular-nums border-r last:border-r-0 border-[rgba(244,241,234,0.10)] transition-colors ${
                      active
                        ? 'bg-[#E89B3C] text-[#0A0B0E] font-semibold'
                        : 'text-[#A8A49B] hover:text-[#F4F1EA] hover:bg-[#1C202B]'
                    }`}
                  >
                    {mult}x
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 6: Camera & On-Air Overlay Selector */}
        <section className="flex flex-col gap-2 border-t border-[rgba(244,241,234,0.10)] pt-2.5">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[9.5px] font-semibold tracking-[0.14em] text-[#A8A49B] uppercase">
              CAMERA PRESETS (KEYS 1–4)
            </span>
            <div className="grid grid-cols-4 border border-[rgba(244,241,234,0.14)] bg-[#0A0B0E]">
              {CAMERA_OPTIONS.map((cam) => {
                const active = cameraPreset === cam.id;
                return (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => onSelectCamera(cam.id)}
                    className={`h-7 font-mono text-[9.5px] border-r last:border-r-0 border-[rgba(244,241,234,0.10)] transition-colors ${
                      active
                        ? 'bg-[#1C202B] text-[#D9A441] font-semibold'
                        : 'text-[#A8A49B] hover:text-[#F4F1EA] hover:bg-[#1C202B]/70'
                    }`}
                  >
                    {cam.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-mono text-[9.5px] font-semibold tracking-[0.14em] text-[#A8A49B] uppercase">
              ON-AIR OVERLAY (H / O)
            </span>
            <div className="grid grid-cols-3 border border-[rgba(244,241,234,0.14)] bg-[#0A0B0E]">
              {OVERLAY_OPTIONS.map((opt) => {
                const active = overlayMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectOverlayMode(opt.id)}
                    className={`h-7 font-mono text-[9.5px] tracking-[0.06em] border-r last:border-r-0 border-[rgba(244,241,234,0.10)] transition-colors ${
                      active
                        ? 'bg-[#D9A441] text-[#0A0B0E] font-semibold'
                        : 'text-[#A8A49B] hover:text-[#F4F1EA] hover:bg-[#1C202B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleFullscreenCapture}
            className="w-full h-8 flex items-center justify-center gap-2 border border-[#D9A441] bg-[#1C202B] hover:bg-[#D9A441] hover:text-[#0A0B0E] text-[#D9A441] font-mono text-[10px] font-semibold tracking-[0.1em] transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>FULLSCREEN 16:9 CAPTURE (F)</span>
          </button>

          <p className="font-mono text-[8.5px] leading-[1.45] text-[#5F636E] text-center">
            F Fullscreen · H Clean/On-Air · O Cycle Overlay · ←/→ Beats · Space Play · R Replay
          </p>
        </section>
      </div>
    </aside>
  );
};
