/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/ui/views/WebViews/**',
    './node_modules/copilot/src/**/*.ts',
    './node_modules/copilot/src/copilot.css',
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
