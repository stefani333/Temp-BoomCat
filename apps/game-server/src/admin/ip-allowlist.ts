/**
 * 后台 IP 白名单与真实客户端 IP 解析。
 *
 * 安全边界：
 * 1. 只有当直连对端属于受信代理时，才读取 X-Forwarded-For。
 * 2. X-Forwarded-For 从右向左取第一个非受信代理地址，客户端伪造的左侧条目不参与判定。
 * 3. 白名单为空时，非生产环境默认放行以便本地开发；生产环境默认拒绝（fail closed）。
 */

export interface IpRange {
  /** 归一化后的网络地址。 */
  network: bigint;
  /** 前缀长度：IPv4 为 0-32，IPv6 为 0-128。 */
  prefix: number;
  bits: 32 | 128;
  /** 原始配置项，用于错误提示，不含敏感信息。 */
  source: string;
}

function stripZone(ip: string): string {
  const index = ip.indexOf('%');
  return index === -1 ? ip : ip.slice(0, index);
}

function stripBrackets(ip: string): string {
  const trimmed = ip.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return trimmed.slice(1, -1);
  return trimmed;
}

/** 去掉 IPv4 的端口后缀（例如 127.0.0.1:54321）。 */
function stripPort(ip: string): string {
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    return ip.slice(0, ip.lastIndexOf(':'));
  }
  return ip;
}

export function normaliseIp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let value = stripZone(stripBrackets(stripPort(raw.trim()))).toLowerCase();
  if (!value) return null;
  if (value === '::1') return '::1';
  // 统一 IPv4 映射地址，避免 127.0.0.1 与 ::ffff:127.0.0.1 被当作两个地址。
  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) value = mapped[1] as string;
  return value;
}

export function parseIpv4(value: string): bigint | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  let result = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = (result << 8n) | BigInt(octet);
  }
  return result;
}

export function parseIpv6(value: string): bigint | null {
  if (!value.includes(':')) return null;
  let text = value;
  // 处理内嵌 IPv4，例如 ::ffff:192.168.1.1
  if (text.includes('.')) {
    const lastColon = text.lastIndexOf(':');
    const ipv4 = parseIpv4(text.slice(lastColon + 1));
    if (ipv4 === null) return null;
    const high = ((ipv4 >> 16n) & 0xffffn).toString(16);
    const low = (ipv4 & 0xffffn).toString(16);
    text = `${text.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? (halves[0] as string).split(':') : [];
  const tail = halves.length === 2 && halves[1] ? (halves[1] as string).split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 0 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (groups.length !== 8) return null;
  let result = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    result = (result << 16n) | BigInt(parseInt(group, 16));
  }
  return result;
}

export function parseIp(value: string): { value: bigint; bits: 32 | 128 } | null {
  const normalised = normaliseIp(value);
  if (!normalised) return null;
  if (normalised.includes(':')) {
    const parsed = parseIpv6(normalised);
    return parsed === null ? null : { value: parsed, bits: 128 };
  }
  const parsed = parseIpv4(normalised);
  return parsed === null ? null : { value: parsed, bits: 32 };
}

/** 解析 `IP` 或 `IP/前缀` 形式的白名单条目；非法条目返回 null。 */
export function parseIpRange(entry: string): IpRange | null {
  const source = entry.trim();
  if (!source) return null;
  const slash = source.indexOf('/');
  const ipPart = slash === -1 ? source : source.slice(0, slash);
  const parsed = parseIp(ipPart);
  if (!parsed) return null;
  let prefix: number = parsed.bits;
  if (slash !== -1) {
    const rawPrefix = source.slice(slash + 1);
    if (!/^\d{1,3}$/.test(rawPrefix)) return null;
    prefix = Number(rawPrefix);
    if (prefix < 0 || prefix > parsed.bits) return null;
  }
  const hostBits = BigInt(parsed.bits - prefix);
  const mask = prefix === 0 ? 0n : ((1n << BigInt(parsed.bits)) - 1n) ^ ((1n << hostBits) - 1n);
  return {
    network: parsed.value & mask,
    prefix,
    bits: parsed.bits,
    source,
  };
}

export function parseIpAllowlist(raw: string | undefined): IpRange[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map(parseIpRange)
    .filter((item): item is IpRange => item !== null);
}

export function isIpInRanges(ip: string, ranges: readonly IpRange[]): boolean {
  const parsed = parseIp(ip);
  if (!parsed) return false;
  for (const range of ranges) {
    if (range.bits !== parsed.bits) continue;
    const hostBits = BigInt(range.bits - range.prefix);
    const mask = range.prefix === 0 ? 0n : ((1n << BigInt(range.bits)) - 1n) ^ ((1n << hostBits) - 1n);
    if ((parsed.value & mask) === range.network) return true;
  }
  return false;
}

/**
 * 解析真实客户端 IP。
 * 只有直连对端是受信代理时才读取 X-Forwarded-For，并从右向左取第一个非受信地址。
 */
export function resolveClientIp(input: {
  remoteAddress?: string | null;
  forwardedFor?: string | null;
  trustedProxies?: readonly IpRange[];
}): string | null {
  const remote = normaliseIp(input.remoteAddress);
  const trusted = input.trustedProxies ?? [];
  if (!remote) return null;
  const forwarded = typeof input.forwardedFor === 'string' ? input.forwardedFor : '';
  if (trusted.length === 0 || !isIpInRanges(remote, trusted) || !forwarded.trim()) {
    return remote;
  }
  const candidates = forwarded
    .split(',')
    .map(item => normaliseIp(item))
    .filter((item): item is string => item !== null);
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const candidate = candidates[index] as string;
    if (!isIpInRanges(candidate, trusted)) return candidate;
  }
  return candidates[0] ?? remote;
}

export interface AdminIpPolicyOptions {
  allowlist: readonly IpRange[];
  trustedProxies: readonly IpRange[];
  /** 白名单为空时是否放行；生产环境必须为 false。 */
  allowWhenEmpty: boolean;
}

export class AdminIpPolicy {
  constructor(private readonly options: AdminIpPolicyOptions) {}

  get isEmpty(): boolean {
    return this.options.allowlist.length === 0;
  }

  resolve(remoteAddress: string | undefined | null, forwardedFor: string | undefined | null): string | null {
    return resolveClientIp({
      remoteAddress,
      forwardedFor,
      trustedProxies: this.options.trustedProxies,
    });
  }

  isAllowed(ip: string | null): boolean {
    if (!ip) return false;
    if (this.options.allowlist.length === 0) return this.options.allowWhenEmpty;
    return isIpInRanges(ip, this.options.allowlist);
  }
}
