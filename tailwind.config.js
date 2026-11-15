/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        teal: {
          50: '#edf8ec',
          100: '#dff1dc',
          200: '#c0e4ba',
          300: '#9bd393',
          400: '#72bf67',
          500: '#4caa49',
          600: '#368d3c',
          700: '#2a7133',
          800: '#245b2d',
          900: '#1b4825',
          950: '#0e2a16',
        },
      },
    },
  },
  plugins: [],
};
