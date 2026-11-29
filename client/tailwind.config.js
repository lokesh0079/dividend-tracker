/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        fintech: {
          green: '#10B981',
          emerald: '#059669',
          dark: '#0F172A',
          cardDark: '#1E293B',
          borderDark: '#334155',
          textMuted: '#94A3B8'
        }
      }
    },
  },
  plugins: [],
}
