// ESLint flat config for the LaunchpadProMK3 Mixxx controller mapping
// Declares the globals provided by the Mixxx controller scripting environment
// so that no-undef reports real defects rather than platform noise

export default [
  {
    files: ["LaunchpadProMK3.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        // Mixxx controller scripting API
        engine: "readonly",
        midi: "readonly",
        script: "readonly",
        print: "readonly",
        // Loaded via XML before this file (lodash.mixxx.js, midi-components-0.0.js)
        components: "readonly",
        _: "readonly",
        colorCodeToObject: "readonly",
      },
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["warn", { args: "after-used", argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
      "no-redeclare": "warn",
      "no-empty": "warn",
      "no-fallthrough": "error",
      "no-unreachable": "error",
      "no-constant-condition": "warn",
      "no-dupe-keys": "error",
      "no-duplicate-case": "error",
      "valid-typeof": "error",
    },
  },
  {
    // Test harness runs in Node, not in Mixxx
    files: ["test/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: {
        console: "readonly",
        require: "readonly",
        process: "readonly",
        __dirname: "readonly",
      },
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
];
