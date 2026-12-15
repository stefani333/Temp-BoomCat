import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// 每个用例结束后卸载组件、清理假定时器与浏览器存储，避免用例之间共享残留的 DOM、定时器与会话。
afterEach(() => {
  cleanup();
  if (vi.isFakeTimers()) {
    vi.clearAllTimers();
    vi.useRealTimers();
  }
  localStorage.clear();
});
