/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "selector",
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        cicBlue: "#002147",
        cicYellow: "#f2a900",
      },
    },
  },
  plugins: [],
};
