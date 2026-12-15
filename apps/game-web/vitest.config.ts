import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// 复用应用 Vite 配置（React 插件、base 与代理配置保持一致），只覆盖测试相关字段：
// 用例运行在 jsdom 中，只收集 src 下的 *.test.ts(x)，因此不会进入生产构建，也不影响 ui:smoke。
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      setupFiles: ['./vitest.setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      clearMocks: true,
      restoreMocks: true,
    },
  }),
);
