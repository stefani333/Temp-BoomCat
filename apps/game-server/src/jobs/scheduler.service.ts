import { Inject, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import { MultiplayerService } from '../multiplayer.service';
import { CleanupService } from './cleanup.service';
import { AdminRuntime } from '../admin/runtime';

const VOTE_TICK_MS = 1_000;
const CLEANUP_TICK_MS = 60_000;
const RETENTION_TICK_MS = 60 * 60_000;

/**
 * 单实例定时任务。投票以数据库中的绝对截止时间为准，不依赖进程内计时器，
 * 因此重启后下一轮扫描会继续处理过期投票。
 */
@Provide()
@Scope(ScopeEnum.Singleton)
export class SchedulerService {
  @Inject()
  multiplayerService!: MultiplayerService;

  @Inject()
  adminRuntime!: AdminRuntime;

  private timers: NodeJS.Timeout[] = [];

  private voteBusy = false;

  private cleanupBusy = false;

  private started = false;

  private cleanup!: CleanupService;

  start(): void {
    if (this.started) return;
    this.started = true;
    this.cleanup = new CleanupService(
      this.multiplayerService.store,
      this.multiplayerService.clock,
      this.multiplayerService.rooms
    );
    this.timers.push(
      setInterval(() => {
        void this.tickVotes();
      }, VOTE_TICK_MS)
    );
    this.timers.push(
      setInterval(() => {
        void this.tickCleanup();
      }, CLEANUP_TICK_MS)
    );
    this.timers.push(
      setInterval(() => {
        void this.tickRetention();
      }, RETENTION_TICK_MS)
    );
  }

  stop(): void {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    this.started = false;
  }

  async tickVotes(now: number = this.multiplayerService.clock.now()): Promise<number> {
    if (this.voteBusy) return 0;
    this.voteBusy = true;
    try {
      const due = await this.multiplayerService.store.listDueVoteRooms(now);
      let resolved = 0;
      for (const room of due) {
        const view = await this.multiplayerService.rooms.resolveVoteTimeout(room.id);
        if (view) resolved += 1;
      }
      return resolved;
    } finally {
      this.voteBusy = false;
    }
  }

  async tickCleanup(now: number = this.multiplayerService.clock.now()): Promise<number> {
    if (this.cleanupBusy) return 0;
    this.cleanupBusy = true;
    try {
      return await this.cleanup.closeEligibleRooms(now);
    } finally {
      this.cleanupBusy = false;
    }
  }

  async tickRetention(now: number = this.multiplayerService.clock.now()): Promise<number> {
    const deleted = await this.cleanup.purgeExpiredGames(now);
    // 审计日志按 PD-22 保留 90 天；后台未就绪时跳过，不影响游戏清理。
    if (this.adminRuntime.ready) {
      try {
        await this.adminRuntime.service.purgeExpiredAuditLogs(now);
      } catch {
        // 审计清理失败不阻断定任务，下一轮继续。
      }
    }
    return deleted;
  }

  get cleanupService(): CleanupService {
    return this.cleanup;
  }
}
