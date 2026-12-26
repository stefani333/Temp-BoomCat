# 炸弹猫咪后台双版本

默认入口保持原版。两个界面共用 API、路由、权限和业务页面。新版使用 Vite 的 studio 模式，概览提供开局、完赛、建房三种每日指标，以及同一查询范围内的对局状态分布。

在仓库根目录运行下列命令，两个开发服务器可以同时运行。

| 用途 | 原版 | 新版 |
| --- | --- | --- |
| 启动 | pnpm --filter @bombcat/admin-web dev | pnpm --filter @bombcat/admin-web dev:studio |
| 地址 | http://localhost:5300 | http://localhost:5301 |
| 构建 | pnpm --filter @bombcat/admin-web build | pnpm --filter @bombcat/admin-web build:studio |
| 产物 | apps/admin-web/dist | apps/admin-web/studio/dist |
| 测试 | pnpm --filter @bombcat/admin-web test | pnpm --filter @bombcat/admin-web test:studio |

两端均代理到本机 7001 端口。使用同一主机名时，登录和退出可能影响另一标签页。服务端本地内存模式及首次管理员初始化见仓库 docs/09-阶段D/D-3后台管理/08-部署配置说明.md。请使用独立的本地凭据。内存模式重启后数据清空。

本次没有新增接口、角色、依赖、数据库迁移或部署配置。接口与权限详见同目录的 03-后台API清单.md 和 05-角色与权限矩阵.md。

## 查询与追溯

- 统计和筛选按服务端配置的时区解释。最近 7、30、90 天均含今天，结束时间截至查询时刻。概览卡片进入列表时保留截止时间，再次查询会覆盖至所选日末。
- 7 天和 30 天的增减值比较紧邻的上一段等长时间，按毫秒计算。90 天不比较更早的对局。当前对局房间包含投票中的房间。每日中止与完赛均归入开局日期。
- 通过顶栏选择查询对象。详情链接按权限显示，可通过浏览器返回键回到前一页。筛选条件与部分业务标识会出现在地址栏，请勿公开分享后台链接。
- 审计翻页传回首次查询的 snapshot 毫秒时间上界。重新查询会更新快照。导出独立读取表单条件，必须选择起止日期，最多 31 天、按时间升序前 5000 条。
- 前后端需同时更新。新增 active_game 房间筛选、审计 snapshot、每日 gamesAbandoned 和管理员 timeZone 字段。无数据库结构变更。

## 本地回归检查

在 apps/admin-web 下执行 node_modules/.bin/tsc --noEmit、node_modules/.bin/vitest run 和 node_modules/.bin/vitest run --mode studio。服务端在 apps/game-server 下执行 node_modules/.bin/tsc -p tsconfig.json 后运行 node_modules/.bin/vitest run test/admin*。真实 HTTP 测试使用隔离的内存服务，不连接生产库。
