/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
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
          50: '#FAF8F3',
          100: '#F6F2EA',
          200: '#EDE6D8',
        },
      },
    },
  },
  plugins: [],
};
