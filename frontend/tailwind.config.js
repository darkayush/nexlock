/** @type {import('tailwindcss').Config} */
// "Cyber-security minimalist" design tokens.
// - brand: electric emerald accent (#00E65B primary, #10B981 secondary)
// - slate: overridden with a neutral obsidian scale, so every existing
//   slate-* class renders matte black/gray instead of blue-tinted navy
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#E8FFF1',
          100: '#C7FFDD',
          200: '#8DFDBA',
          300: '#4CF58F',
          400: '#00E65B',
          500: '#10B981',
          600: '#0C9467',
          700: '#0A7553',
          800: '#085C42',
          900: '#064A36',
          950: '#03291E',
        },
        slate: {
          50: '#F4F4F5',
          100: '#F4F4F5',
          200: '#E4E4E7',
          300: '#C4C4CC',
          400: '#9CA3AF',
          500: '#71717A',
          600: '#52525B',
          700: '#2E302F',
          800: '#1C1E1D',
          900: '#121413',
          950: '#090A09',
        },
        ink: {
          DEFAULT: '#090A09',
          900: '#0C0D0C',
          800: '#0F1210',
          700: '#141715',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        // Tighter, more technical corners everywhere
        lg: '6px',
        xl: '8px',
        '2xl': '10px',
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(0, 230, 91, 0.45), 0 0 24px rgba(0, 230, 91, 0.35)',
        'glow-sm': '0 0 14px rgba(0, 230, 91, 0.25)',
      },
      letterSpacing: {
        hud: '0.08em',
        tightest: '-0.03em',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
}
