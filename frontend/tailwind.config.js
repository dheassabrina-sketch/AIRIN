/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['DM Sans', 'sans-serif'],
        display: ['Manrope', 'sans-serif'],
      },
      colors: {
        air: {
          50: '#eff8ff',
          100: '#dff1ff',
          200: '#b8e3ff',
          500: '#1896d4',
          600: '#087ab8',
          700: '#075e91',
          900: '#123952',
        },
      },
      boxShadow: {
        soft: '0 12px 35px rgba(17, 71, 105, 0.08)',
      },
    },
  },
  plugins: [],
};
