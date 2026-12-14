import React from 'react';

export interface AlQayyumOverlayProps {
  visible: boolean;
}

const SURAH_AL_QASAS_28_71_ARABIC =
  'قُلْ أَرَأَيْتُمْ إِن جَعَلَ اللَّهُ عَلَيْكُمُ اللَّيْلَ سَرْمَدًا إِلَىٰ يَوْمِ الْقِيَامَةِ مَنْ إِلَٰهٌ غَيْرُ اللَّهِ يَأْتِيكُم بِضِيَاءٍ ۖ أَفَلَا تَسْمَعُونَ';

/**
 * Beat 5 (Al-Qayyum Mode / Camera 4) — Pure Arabic-Only Surah Al-Qasas (28:71)
 * Large, mobile-readable Obsidian Gold glass card docked cleanly at the bottom of the
 * 16:9 Broadcast Stage. Strictly zero English text, zero buttons, zero telemetry clutter.
 */
export const AlQayyumOverlay: React.FC<AlQayyumOverlayProps> = ({ visible }) => {
  return (
    <section
      data-broadcast-widget="beat5-arabic"
      aria-label="سورة القصص آية ٧١"
      aria-hidden={!visible}
      className={`pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 z-20 w-[min(92%,980px)] transition-all duration-700 ease-out ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
      }`}
    >
      <div className="bg-[rgba(12,15,22,0.84)] backdrop-blur-md border border-[rgba(244,241,234,0.14)] border-t-2 border-t-[#D9A441] px-7 py-5 flex flex-col items-center text-center">
        <p
          dir="rtl"
          lang="ar"
          className="quran-verse text-[#F4F1EA]"
          style={{
            fontSize: 'clamp(1.65rem, 2.85vw, 2.65rem)',
            lineHeight: 2.05,
            fontFeatureSettings: '"liga" 1, "calt" 1',
          }}
        >
          {SURAH_AL_QASAS_28_71_ARABIC}
        </p>

        <div
          className="mt-3 mb-2 h-[1.5px] w-[96px] bg-[#D9A441]"
          aria-hidden="true"
        />

        <span
          dir="rtl"
          lang="ar"
          className="font-arabic font-medium text-[15px] tracking-normal text-[#D9A441]"
        >
          سُورَةُ القَصَص · ٧١
        </span>
      </div>
    </section>
  );
};
