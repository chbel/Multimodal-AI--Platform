/** @type {import('tailwindcss').Config} */
// "Light table" palette: images are examined like slides on a lab light table and annotated with a china marker.
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        table: '#E8EBEE', // app background: the cool grey of the table
        sheet: '#FFFFFF', // panels
        inset: '#F3F5F7', // inputs, wells, hover
        lit: '#F7F9FB', // the backlit image surface
        ink: { DEFAULT: '#1C2127', soft: '#3A424C' }, // text and primary actions
        pencil: '#5D6672', // secondary text
        rule: { DEFAULT: '#D2D7DD', strong: '#B9C0C8' }, // hairlines
        marker: { DEFAULT: '#D23A1E', soft: '#FBE9E5' }, // china-marker red: marks and highlights only
        ok: { DEFAULT: '#2E7A4E', soft: '#E3F1E8' },
        warn: { DEFAULT: '#9A6412', soft: '#FBF0DC' },
        bad: { DEFAULT: '#B3261E', soft: '#FBE7E5' },
      },
      fontFamily: {
        sans: ['"Archivo Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        serif: ['"Newsreader Variable"', 'Georgia', 'serif'],
      },
      fontSize: {
        // Modular scale (ratio ~1.2) on a 15px base
        xs: ['12px', '16px'],
        sm: ['13.5px', '20px'],
        base: ['15px', '23px'],
        lg: ['18px', '26px'],
        xl: ['21.5px', '28px'],
        '2xl': ['26px', '32px'],
        '3xl': ['31px', '36px'],
      },
      borderRadius: {
        panel: '6px',
        control: '4px',
      },
      boxShadow: {
        slide: '0 1px 2px rgba(28,33,39,.12), 0 6px 18px -6px rgba(28,33,39,.25)',
      },
    },
  },
  plugins: [],
}
