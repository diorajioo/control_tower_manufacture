import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#EEF4FB',
          100: '#D6E5F5',
          200: '#C3CEE3',
          300: '#97B5D8',
          400: '#5B8FC4',
          500: '#1E4076',
          600: '#16305C',
          700: '#102347',
          800: '#0B1832',
          900: '#060C1A',
        },
      },
      fontFamily: {
        sans: ['Lato', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config
