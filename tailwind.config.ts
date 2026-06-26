import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx}", "./components/**/*.{js,ts,jsx,tsx}", "./lib/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        cream: "#f8f5ee",
        "light-brown": "#e9e2d8",
        "light-pink": "#f7e4e4",
        "light-blue": "#e0eef7",
        "light-yellow": "#faf3e0"
      },
      borderRadius: {
        xl: "12px"
      },
      boxShadow: {
        soft: "0 10px 30px rgba(89, 72, 56, 0.08)"
      }
    }
  },
  plugins: []
};

export default config;
