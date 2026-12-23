/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Visual CRM Fluxo — azul #2563EB.
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          200: '#bfdbfe',
          300: '#93c5fd',
          400: '#60a5fa',
          500: '#2563eb',
          600: '#1d4ed8',
          700: '#1e40af',
          800: '#1e3a8a',
          900: '#172554',
        },
        // Agenda (post-its marca-texto) e marca Startip do logo.
        agenda: {
          livre: '#b4ff39',
          'livre-fita': '#9be81f',
          ocupado: '#ff5fae',
          'ocupado-fita': '#f0409a',
          meu: '#1e9be0',
          'meu-fita': '#1788c7',
          tinta: '#0f172a',
          apoio: '#475569',
          linha: '#dbe2ea',
          fundo: '#eef2f6',
          whatsapp: '#0b7a3f',
        },
      },
      fontFamily: {
        // Corpo em Montserrat; títulos em Poppins (font-display).
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Inter', 'ui-sans-serif', 'sans-serif'],
      },
      // Raios unificados: 8px em campos/botões, 12px em cards e modais.
      borderRadius: {
        DEFAULT: '6px',
        md: '8px',
        lg: '8px',
        xl: '12px',
        '2xl': '12px',
      },
      boxShadow: {
        // Sombras discretas (visual clean): sem brilho, sem blur pesado.
        glass: '0 1px 2px rgba(2, 6, 23, 0.18), 0 1px 1px rgba(2, 6, 23, 0.1)',
        glow: '0 1px 2px rgba(2, 6, 23, 0.25)',
        pop: '0 12px 32px rgba(2, 6, 23, 0.35)',
      },
      backgroundImage: {
        // Cor sólida da marca (nome mantido por compatibilidade com as telas).
        'gradient-brand': 'linear-gradient(#2563eb, #2563eb)',
      },
    },
  },
  plugins: [],
};
