import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 集成测试会启动真实进程并操作同一本地数据库，必须串行执行避免相互干扰。
    fileParallelism: false,
    testTimeout: 40_000,
    hookTimeout: 40_000,
  },
});
