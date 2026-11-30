import { defineConfig } from 'tsup';

/**
 * 构建可被浏览器构建工具与 Node 直接加载的产物。
 * - 只输出 ESM：当前消费方是 Vite 前端与 Node ESM 检查，没有 CommonJS 运行时消费方。
 * - 打包为单入口文件，避免源码中的无扩展名相对导入在 Node ESM 下无法解析。
 * - 类型声明由 tsc 生成并汇总为单文件，供消费方解析。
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
