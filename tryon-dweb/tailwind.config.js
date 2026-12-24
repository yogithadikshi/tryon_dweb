/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        editorial: ['"Cormorant Garamond"', 'Georgia', 'Times New Roman', 'serif'],
      },
      transitionDuration: {
        DEFAULT: '220ms',
      },
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      colors: {
        navy: {
          950: '#050F21',
          900: '#091933',
          850: '#0C2142',
          800: '#102A52',
          700: '#173666',
        },
        gold: {
          200: '#F6E5B5',
          300: '#E7CA82',
          400: '#D4AF63',
          500: '#C59A45',
          600: '#A67D30',
        },
        ivory: {
          50: '#FFFFFF',
          100: '#FFFFFF',
          200: '#F1F5F9',
        },
      },
    },
  },
  plugins: [],
};
