import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

export type RuntimeEnv = 'development' | 'test' | 'production';

export interface LoadLocalEnvOptions {
  envFile?: string;
  nodeEnv?: string;
  target?: NodeJS.ProcessEnv;
}

export interface LoadLocalEnvResult {
  loaded: boolean;
  appliedKeys: string[];
}

/**
 * 只有明确声明为 development 或 test 时才允许读取本地凭据文件。
 * NODE_ENV 缺失或取值未知时按 production 处理，避免误读本地敏感配置。
 */
export function resolveRuntimeEnv(rawNodeEnv: string | undefined): RuntimeEnv {
  if (rawNodeEnv === 'development' || rawNodeEnv === 'test') {
    return rawNodeEnv;
  }
  return 'production';
}

export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const separator = line.indexOf('=');
    if (separator <= 0) {
      continue;
    }
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/**
 * 在 development/test 下加载 apps/game-server/.env.local。
 * 已存在的进程环境变量一律优先，不被文件覆盖。
 */
export function loadLocalEnv(options: LoadLocalEnvOptions = {}): LoadLocalEnvResult {
  const runtimeEnv = resolveRuntimeEnv(options.nodeEnv ?? process.env.NODE_ENV);
  if (runtimeEnv === 'production') {
    return { loaded: false, appliedKeys: [] };
  }

  const envFile = options.envFile ?? join(__dirname, '../../.env.local');
  const target = options.target ?? process.env;
  if (!existsSync(envFile)) {
    return { loaded: false, appliedKeys: [] };
  }

  const parsed = parseEnvContent(readFileSync(envFile, 'utf8'));
  const appliedKeys: string[] = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (key in target) {
      continue;
    }
    target[key] = value;
    appliedKeys.push(key);
  }
  return { loaded: true, appliedKeys };
}
