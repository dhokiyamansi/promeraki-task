const base = require('./jest.config');

/** Tests that need the real Postgres from docker-compose (`npm run test:db`). */
module.exports = {
  ...base,
  testMatch: ['<rootDir>/test/**/*.db-test.ts'],
  testTimeout: 20_000,
};
