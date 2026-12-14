/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          void: '#0A0B0E',
          surface: '#13161E',
          elevated: '#1C202B',
        },
        ink: {
          primary: '#F4F1EA',
          secondary: '#A8A49B',
          muted: '#5F636E',
        },
        editorial: {
          gold: '#D9A441',
          amber: '#E89B3C',
          vermilion: '#C95B4A',
        },
      },
      fontFamily: {
        serif: ['"IBM Plex Serif"', 'Georgia', 'serif'],
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
        quran: ['"Amiri Quran"', '"Amiri"', 'serif'],
        arabic: ['"IBM Plex Sans Arabic"', '"Amiri"', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
