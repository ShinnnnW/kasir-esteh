/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        daun: '#0A7C9C',
        seduhan: '#B8651B',
        es: '#E6F4F8',
        kertas: '#FBFDFE',
        tinta: '#17303A',
        gulamerah: '#B23A26',
        garis: '#CBE6EE',
      },
      fontFamily: {
        sans: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        kartu: '16px',
        panel: '20px',
        tombol: '12px',
        input: '10px',
      },
      boxShadow: {
        panel: '0 8px 32px rgba(23, 48, 58, 0.14)',
        modal: '0 16px 48px rgba(23, 48, 58, 0.22)',
      },
    },
  },
  plugins: [],
};
