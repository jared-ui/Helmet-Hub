/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        charcoal: '#1F2328',
        safety: '#FF6B00',
        success: '#2E7D32',
        warning: '#F9A825',
        danger: '#D32F2F',
        surface: '#F5F6F8',
      },
      fontFamily: {
        heading: ['Montserrat', 'sans-serif'],
        body: ['Inter', 'sans-serif'],
      },
      borderRadius: {
        card: '12px',
      }
    },
  },
  plugins: [],
}
