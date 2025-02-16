module.exports = {
  plugins: {
    autoprefixer: {},
    tailwindcss: {},
    'postcss-import': require('postcss-import'),
    'postcss-url': { url: 'inline' },
  },
};
