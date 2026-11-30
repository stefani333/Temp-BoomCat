/** 服务端时间来源。所有业务时间都从这里取，测试可以注入固定时钟。 */
export interface Clock {
  now(): number;
}

export class SystemClock implements Clock {
  now(): number {
    return Date.now();
  }
}

/** 固定时钟：只用于测试与确定性验证，不参与生产运行。 */
export class FixedClock implements Clock {
  constructor(private current: number) {}

  now(): number {
    return this.current;
  }

  set(value: number): void {
    this.current = value;
  }

  advance(ms: number): void {
    this.current += ms;
  }
}
