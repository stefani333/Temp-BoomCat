import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 后台独立站点：默认挂在 admin 子域根路径，本地开发端口 5300，API 代理到 game-server。
export default defineConfig({
  base: '/',
  plugins: [react()],
  server: {
    port: 5300,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.BOMBCAT_SERVER_PORT ?? '7001'}`,
        changeOrigin: true,
      },
    },
  },
});
