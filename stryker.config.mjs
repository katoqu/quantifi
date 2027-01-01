export default {
  testRunner: 'command',
  commandRunner: {
    command: 'node --test pwa/workout-model.test.js pwa/workout-import.test.js pwa/strength.test.js pwa/hold-timer.test.js pwa/db.test.js',
  },
  mutate: [
    'pwa/workout-model.js',
    'pwa/workout-import.js',
    'pwa/strength.js',
    'pwa/hold-timer.js',
    'pwa/db.js',
  ],
  coverageAnalysis: 'off',
  reporters: ['clear-text', 'progress', 'html'],
  htmlReporter: {
    fileName: 'reports/mutation/mutation.html',
  },
};
