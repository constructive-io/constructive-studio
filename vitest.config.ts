import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    mainFields: ['module', 'jsnext:main', 'jsnext', 'main'],
    dedupe: ['graphql', 'react', 'react-dom'],
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    server: {
      deps: {
        inline: [/@constructive-workspace\//, /@constructive-io\//, 'graphql'],
      },
    },
  },
});
