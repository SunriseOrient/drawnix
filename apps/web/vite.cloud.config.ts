import { defineConfig, mergeConfig } from 'vite';
import baseConfig from './vite.config';

export default defineConfig(
  mergeConfig(baseConfig, {
    server: {
      proxy: {
        '/api': {
          target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:3000',
          changeOrigin: true,
        },
      },
    },
  })
);
