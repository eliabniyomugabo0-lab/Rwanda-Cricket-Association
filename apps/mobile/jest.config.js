/**
 * Jest config for the Expo app.
 *
 * `jest-expo` supplies the React Native transform, environment and module
 * mocks; the mapper mirrors the `@/*` path alias from tsconfig.json.
 */
module.exports = {
  preset: 'jest-expo',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
  },
  // Relative glob (no `<rootDir>` prefix): jest joins an absolute prefix with
  // `\` on Windows, which escapes the `?` in `?(*.)` and matches nothing.
  testMatch: ['**/?(*.)+(test).[jt]s?(x)'],
};
