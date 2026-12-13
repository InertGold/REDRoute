/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Fira Sans"', "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
        mono: ['"Fira Code"', "ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
      },
      colors: {
        void: "#06090F",
        console: "#0B111C",
        recessed: "#070D17",
        panel: "#0E1624",
        hairline: "#1B263B",
        "hairline-strong": "#2B3D5B",
      },
    },
  },
  plugins: [],
};
