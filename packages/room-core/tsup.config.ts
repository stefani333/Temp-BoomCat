import { defineConfig } from 'tsup';

/**
 * 房间领域包的构建配置，与 game-core 保持一致。
 * - 只输出 ESM，供 Node 服务端与浏览器构建工具加载。
 * - platform 为 neutral：核心逻辑不依赖 Node、浏览器或 Socket.IO。
 * - 单入口打包，避免无扩展名相对导入在 Node ESM 下无法解析。
 */
export default defineConfig({
  entry: ['src/index.ts'],
  outDir: 'dist',
  format: ['esm'],
  target: 'es2022',
  platform: 'neutral',
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  minify: false,
});
