module.exports = function (api) {
  api.cache(true);
  return {
    presets: [['babel-preset-expo', { jsxImportSource: 'nativewind' }], 'nativewind/babel'],
    // Lets Drizzle's generated `.sql` migration files be bundled into the app.
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
