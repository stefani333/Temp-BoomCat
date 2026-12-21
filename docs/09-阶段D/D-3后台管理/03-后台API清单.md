# 后台 API 清单

- 文档编号：D3-03
- 编写日期：2026-12-21
- 实现文件：`apps/game-server/src/admin/controller.ts`
- 统一前缀：`/api/admin/v1`
- 鉴权：管理员会话 Cookie `bombcat.admin.session`（HttpOnly、SameSite=Strict、生产 Secure）
- 响应：成功 `{ ok: true, data }`；失败 `{ ok: false, error: { code, message, requestId, retryable, resyncRequired } }`
- 不安全方法必须携带 `x-admin-csrf`，其值来自 `bombcat.admin.csrf` Cookie，并与会话中保存的 CSRF 哈希匹配
- 所有接口先校验 IP 白名单，再校验会话，再校验权限点

## 1. 接口总表

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| POST | `/auth/login` | 无（受 IP 白名单与登录限流/锁定） | 账号密码登录，下发会话与 CSRF Cookie |
| GET | `/auth/me` | 登录 | 当前管理员与权限 |
| POST | `/auth/logout` | 登录 + CSRF | 撤销当前会话 |
| GET | `/dashboard` | `dashboard.read` | 概览指标、趋势、最近房间/对局/事件 |
| GET | `/statistics` | `statistics.read` | 趋势与分布 |
| GET | `/players` | `players.read` | 玩家分页列表 |
| GET | `/players/:playerId` | `players.read` | 玩家详情（写敏感查询审计） |
| GET | `/rooms` | `rooms.read` | 房间分页列表 |
| GET | `/rooms/:roomId` | `rooms.read` | 房间详情（写敏感查询审计） |
| GET | `/games` | `games.read` | 对局分页列表 |
| GET | `/games/:gameId` | `games.read` | 对局详情（写敏感查询审计） |
| GET | `/audit-logs` | `audit.read` | 审计分页列表（写敏感查询审计） |
| GET | `/audit-logs/:id` | `audit.read` | 审计详情 |
| GET | `/audit-logs/export` | `audit.export` | CSV 导出，最大 31 天、5000 行 |
| GET | `/system` | `system.read` | 运行与依赖状态 |
| GET | `/admins` | `admins.read` | 管理员列表 |
| POST | `/admins` | `admins.manage` | 新建管理员 |
| PATCH | `/admins/:id` | `admins.manage` | 修改角色、状态、显示名称 |
| GET | `/roles` | `roles.read` | 固定角色权限矩阵 |

## 2. 查询参数

### 2.1 时间范围

- `range=7d|30d|90d`：概览与统计使用，默认 7d。
- `from`、`to`：ISO 8601 字符串或毫秒时间戳；最大跨度 366 天。
- 列表接口的 `from`、`to` 可选，不传表示不限时间。
- 审计导出最大跨度 31 天；CSV 最多 5000 行。

### 2.2 分页

- `page`：从 1 开始，非法值回落为 1。
- `pageSize`：默认 20，服务端上限 100，超出按 100 返回。
- 返回 `{ items, total, page, pageSize }`。

### 2.3 各列表筛选

| 接口 | 参数 |
| --- | --- |
| `/players` | `keyword`（ID 或房间昵称）、`from`、`to` |
| `/rooms` | `code`、`status`、`from`、`to` |
| `/games` | `roomCode`、`gameId`（片段）、`status`、`winnerPlayerId`、`from`、`to` |
| `/audit-logs` | `eventType`、`result=success\|failure\|denied`、`from`、`to` |

## 3. 关键响应结构

### 3.1 登录

```json
{
  "admin": {
    "adminId": "uuid",
    "username": "ops",
    "displayName": "运营",
    "role": "operator",
    "roleLabel": "运营",
    "permissions": ["dashboard.read", "players.read"]
  },
  "expiresAt": 1797873439212
}
```

### 3.2 概览

```json
{
  "range": { "from": 0, "to": 0, "timeZone": "Asia/Shanghai" },
  "totals": {
    "roomTotal": 0, "gameTotal": 0, "finishedGameTotal": 0,
    "completionRate": null, "averageDurationMs": null,
    "onlineRoomCount": 0, "waitingRoomCount": 0
  },
  "daily": [{ "date": "2026-12-20", "roomsCreated": 0, "gamesStarted": 0, "gamesFinished": 0, "completionRate": null, "averageDurationMs": null }],
  "roomSizeDistribution": [{ "key": "4", "count": 3 }],
  "gameStatusDistribution": [{ "key": "finished", "count": 2 }],
  "recentRooms": [],
  "recentGames": [],
  "recentEvents": []
}
```

### 3.3 对局详情

包含 `participants`（玩家标识、座位、昵称）、`actionStats`（动作类型、次数、最后版本）、`publicEvents`、`resultSummary`。

明确不包含：`state`、`seed`、`rngState`、`actionPayload`、手牌、抽牌堆、私有事件。

### 3.4 系统状态

包含 `version`、`uptimeSeconds`、`storageMode`、`ready`、`database`、`migrations`、`migrationPending`、`migrationUnexpected`、`recovery`、`health`、`timeZone`、`auditRetentionDays`。

不含环境变量、连接串、数据库密码、密钥。

### 3.5 审计导出

- `Content-Type: text/csv; charset=utf-8`
- `Content-Disposition: attachment; filename="audit-<时间戳>.csv"`
- 列：`id, created_at, actor_username, event_type, target_type, target_id, result, request_id, ip`
- 导出成功后写入 `audit.export` 审计事件，detail 仅记录时间范围、行数与上限，不记录导出内容。

## 4. 错误码

| 错误码 | HTTP | 场景 |
| --- | --- | --- |
| `ADMIN_AUTH_REQUIRED` | 401 | 未登录或会话失效 |
| `ADMIN_INVALID_CREDENTIALS` | 401 | 账号或密码错误、账号停用（统一文案） |
| `ADMIN_LOCKED` | 423 | 登录失败次数超限 |
| `ADMIN_CSRF_INVALID` | 403 | CSRF 缺失或不匹配 |
| `ADMIN_IP_DENIED` | 403 | 不在 IP 白名单 |
| `ADMIN_FORBIDDEN` | 403 | 权限点不足 |
| `ADMIN_SELF_CHANGE_FORBIDDEN` | 403 | 修改自己的角色或状态 |
| `ADMIN_LAST_SUPER` | 409 | 停用或降级最后一个有效超级管理员 |
| `ADMIN_EXISTS` | 409 | 账号已存在 |
| `INVALID_ARGUMENT` | 400 | 参数、时间范围、角色或密码策略不合法 |
| `RESOURCE_NOT_FOUND` | 404 | 对象不存在 |
| `RATE_LIMITED` | 429 | 登录或请求频率超限 |
| `SERVICE_UNAVAILABLE` | 503 | 后台尚未初始化 |

## 5. 兼容性

1. `/api/v1/*` 与 Socket.IO 协议未修改。
2. 后台接口不复用 `/api/v1` 前缀，避免与玩家限流、鉴权混用。
3. 游客令牌无法访问任何 `/api/admin/v1` 接口。
4. 后台不代理 `/socket.io/`，不建立实时连接。
