import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        timeout: 600_000,
        /** 与 dev 代理之间的 socket 超时，避免大文件上传中途被断开 */
        proxyTimeout: 600_000,
      },
      '/static': { target: 'http://127.0.0.1:3000', changeOrigin: true },
    },
  },
});
