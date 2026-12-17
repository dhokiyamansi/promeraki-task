/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/**/*.test.ts'],
  // Prisma's generated TypeScript imports "./x.js"; point Jest to the "./x.ts" source instead.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
};
