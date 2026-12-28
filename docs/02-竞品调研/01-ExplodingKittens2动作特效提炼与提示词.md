# Exploding Kittens 2 动作特效提炼与改造提示词库

- 参考视频（用户指定）：https://www.youtube.com/watch?v=G3LPgr3mOrQ （CHAOTIC CAT CARD GAME!! - Exploding Kittens 2 (PC Gameplay)，Stumpt）
- 对标产品：Exploding Kittens 2（Marmalade Game Studio，2024，PC / 移动端）
- 适用对象：`apps/game-web` 牌桌演出（`src/table/canvas/*`、`src/visual/*`）
- 用途：按动作逐条给出实拍分镜、差距判断、改造点与可直接使用的提示词，供美术出参考图或由 AI 直接改代码
- 版本记录：
  - v1（提交 `c03cc89`）：无视频画面，依据商店页文案、评测描述与官方截图推断。
  - v2（本版）：补齐实拍画面核对，修正 NOPE、爆炸淘汰、回合、胜利等演出的描述，新增开局仪式、洗牌云团、偷牌翻面、淘汰后状态、文案层级规范；对仍未取到帧的动作显式标注「待补帧」。

---

## 0. 来源与取样方法

### 0.1 实际取样来源

| 来源 | 取得内容 | 在本文中的角色 |
| --- | --- | --- |
| YouTube `G3LPgr3mOrQ` | 页面元数据（标题、频道、时长、简介）可读；播放器对当前出口 IP 触发「请登录以确认你不是机器人」，无法播放与下载 | 只用于确认对标对象 |
| B 站 `BV1tw1tYLEvZ`（28:13，720P） | 同主播 Stumpt 的 Exploding Kittens 2 PC 实况，简介指向 `youtube.com/@stumpt`，同为 PC 版实机画面 | 主要实拍素材，下文时间戳均指该片 |
| Steam 商店页 App `2999030` | 官方预告片（29.9s，1080P，H.264）与 5 张 1080P 官方截图 | 补充镜头语言与牌面特写 |
| 本仓库代码 | `table/canvas/effects.ts`、`actionSequence.ts`、`bombSequence.ts`、`visual/animation.ts`（`DUR`、`EASE`） | 现状对照与改造落点 |

说明：用户指定视频与取样视频不是同一期节目，但主播、游戏、平台、UI 版本一致。本文所有「实拍」结论以取样帧为准，不冒充原视频逐秒对齐。

### 0.2 取样方法

1. 全片按 2fps 抽 3384 帧（640x360），逐帧灰度差聚类得到 216 个动作片段（阈值 8.0，间隔 1.5s 内合并）。
2. 对其中 30 余个候选窗口做 4 至 5fps 密集抽帧并人工逐格核对，确认动作起止与中间帧。
3. 预告片按 2fps 抽 60 帧，用于补充实况中未出现的大卡与转场镜头。
4. 归档 14 张带时间戳的拼图到 `./截图/`，每格左上角黑底黄字为该帧秒数。

### 0.3 已核对与待补帧

| 状态 | 动作 |
| --- | --- |
| 已取到完整帧 | 主菜单与模式选择、加载页、开局倒计时、发牌、先手开场仪式、`YOUR TURN!` 横幅、`XXX'S TURN` 标签、`PLAYING...` 标签、`REDIRECT TURN TO` 标签、手牌拖拽与抬起、出牌落桌、底部 caption 条、NOPE 毛臂砸牌与大字、抽到炸弹猫的揭示段、爆炸淘汰五段、淘汰后座位与头像状态、放回牌堆提示、洗牌云团、偷牌大卡翻面、目标准星、胜利领奖台、预告片中的 SEE THE FUTURE 大卡与云团 |
| 仅取到静态牌面或提示 | 攻击（黄色爆炸纹牌面 + `REDIRECT TURN TO` 标签）、跳过、恩惠、拆除（绿色牌面）、预见未来（粉色牌面）、洗混（彩虹牌面） |
| 待补帧 | 攻击爪击 / 跳过扫条 / 恩惠光束 / 预见未来三张翻牌 / 拆除剪线 的完整过程，第 4 节相应条目已标注 |

---

## 1. 实拍时间轴（抽样）

| 时间 | 画面 | 归类 |
| --- | --- | --- |
| 00:00 - 00:12 | 手绘客厅主菜单，黑猫坐红色坐垫，卡牌造型按钮，悬停爆出彩纸 | 外围 |
| 00:13 - 00:16 | `SELECT A GAME MODE`，三张倾斜卡牌按钮（好友 / 陌生人 / 机器人） | 外围 |
| 01:22 - 01:24 | 加载页：暗红底 + 火焰 + 黑猫 + 斜排标题 | 外围 |
| 01:24 - 01:26 | 桌面清空，四家手牌从中央牌堆沿弧线飞到各自座位 | 发牌 |
| 01:26 - 01:28 | 牌堆与 `EXPLODING KITTENS 2` 标志牌落位，炸弹计数箱滑入 | 发牌 |
| 01:37 - 01:38 | 先手仪式：顶部大字 + 彩带 + 头像聚光（第一局文案为 `THE ONE WHO IS OWNED BY THEIR CAT GOES FIRST!`） | 开局仪式 |
| 01:39 - 01:40 | `YOUR TURN!` 奶油黄斜纹横幅 + 红猫牌角色 | 回合 |
| 01:54 - 01:56 | `NOPE!` 紫粉毛臂从上方砸下红卡，红色大字盖住画面中央 | 休想 |
| 02:03 - 02:05 | 牌面飞向镜头（斜向放大带运动模糊），随后接第二次 `NOPE!` | 出牌 / 休想 |
| 02:28 - 02:31 | 绿手光标把牌从手牌拖到桌面中央，牌放大落桌，`PLAYING...` 与 caption 出现 | 出牌 |
| 02:32 - 02:33 | 对手回合黑色小标签 `YAZZY'S TURN` | 回合 |
| 02:37 - 02:38 | 牌堆顶升起白色光柱，抽牌落手后手牌描白边高亮 | 抽牌 |
| 03:10 - 03:12 | 目标头像叠红色准星与 `MATCHING FOR XXX`，大号卡背悬停在目标上方 | 选目标 / 偷牌 |
| 05:13 - 05:16 | 出牌后出牌者头像描黄边，牌堆顶翻出彩虹牌面 | 出牌 / 洗混牌面 |
| 06:42 - 06:46 | `PROOTZEL IS ABOUT TO SHUFFLE!`，牌堆上长出白色漫画云团后消散 | 洗混 |
| 10:42 - 10:45 | 星爆 → 灰烟 → 火焰边框 + 死猫 + `JAZZY EXPLODED!` | 爆炸淘汰 |
| 10:48 - 10:54 | 被淘汰者座位换成黑猫遗像，caption 切为 `HAS BEEN ELIMINATED!`，随后进入放回牌堆提示 | 淘汰后状态 / 放回 |
| 10:49 - 10:50 | 目标头像上方弹出 `REDIRECT TURN TO XXX` 标签 | 攻击结果 |
| 11:04 - 11:07 | 手牌拖出时牌面放大倾斜跟手，落桌后头像亮起黄边 | 出牌 |
| 12:44 - 12:52 | 大猫头像弹出 → 暗角 + 炸弹大卡 + `HAS DRAWN AN EXPLODING KITTEN!` → 星爆 → 云团 → 速度线 → 火焰框 + 死猫 + `EXPLODED!` → `HAS BEEN ELIMINATED!` | 抽到炸弹 / 爆炸淘汰 |
| 15:17 - 15:21 | `WINNER` 白字压在暗红散景上，`1ST` 至 `4TH` 领奖台依次站猫 | 胜利 |
| 16:16 - 16:22 | 新一局倒计时 `5` 至 `0` 压在中央头像上 | 发牌 |
| 16:28 - 16:38 | 先手仪式：`THE ONE WHO MAKES UNCOMFORTABLY LONG EYE CONTACT GOES FIRST!` + 发光电视框大猫 + 彩带 + `THAT MEANS YOU, XXX` | 开局仪式 |

---

## 2. 实拍得出的十二条演出规律

1. **文案分四级，位置固定，不互相抢位**
   - 一级：全屏大字或全屏横幅（`YOUR TURN!`、`WINNER`、`NOPE!`）。
   - 二级：画面中部的黄色黑描边大字（`PROOTZEL HAS DRAWN AN EXPLODING KITTEN!`、`XXX EXPLODED!`、`THE ONE WHO MAKES UNCOMFORTABLY LONG EYE CONTACT GOES FIRST!`）。
   - 三级：底部居中深色半透明条上的白字 caption（`XXX PLAYS <牌名>`、`XXX STEALS A CARD FROM YYY`、`XXX IS ABOUT TO SHUFFLE!`、`MATCHING FOR XXX`、`XXX HAS BEEN ELIMINATED!`）。
   - 四级：贴着头像的黑色圆角小标签（`XXX'S TURN`、`PLAYING...`、`REDIRECT TURN TO XXX`），带小箭头指向头像。
2. **指针被角色化**：自己回合是白色手套，其他玩家与系统动作是绿色三指手，NOPE 是紫粉色毛臂，恩惠类动作是粉色手。它们直接抓牌、砸牌、指牌，而不是高亮描边。
3. **卡牌有实体感**：手牌是扇形排布的白边厚卡，拖出时放大并跟随指针倾斜；落到桌面中央后保持面朝上停留，直到下一次动作才飞走。
4. **桌面是布景而非背景板**：木桌、地毯、玩具鸭、陶碗、蜡烛、坐垫都在画面内并有投影；动作特效叠在布景之上，很少整屏替换。
5. **头像是一台装着猫的老式电视机**：四家头像分别坐在紫、绿、橙、红色电视框里，可整台弹出放大做反应（`!?`、`UH OH...`），淘汰后换成白框黑猫遗像。
6. **爆炸不是一层粒子，而是五段场景切换**：亮黄星爆 → 橙色云团铺满 → 红橙速度线 → 火焰边框 + 死猫立绘 + 黄色大字 → 画面去饱和成棕褐 + 淘汰 caption。每段都是整屏状态，不是局部特效。
7. **NOPE 是「打断」而不是「盖章」**：一条毛臂带着红卡从天而降砸在桌面中央，压住刚才的牌，再叠一个旋转的红色大字。
8. **全屏横幅只用两次**：`YOUR TURN!`（奶油黄斜纹带 + 红猫牌角色，约 0.6s）与 `WINNER`（暗红散景 + 领奖台）。其他回合切换只用四级小标签。
9. **大卡揭示是「悬停翻面」**：偷牌与查看类动作，先在目标上方悬停一张超大卡背，再翻成正面，最后飞入获得者手牌，全程伴随 caption 说明。
10. **洗混用漫画云团**：牌堆上直接长出一朵白色粗描边云，体积膨胀再消散，没有传统洗牌交错动画（预告片中另有带眼睛的云团生物飞过）。
11. **状态贴纸**：被偷牌方头像上贴一枚粉色甜甜圈贴纸；牌桌左侧有沿弧线排列的黑色 X 眼猫头令牌用于计数。
12. **节奏短促**：单个动作的实拍时长多在 0.6 至 2.4s；只有爆炸淘汰与先手仪式超过 2s，且用整屏切换而不是拖长缓动。

---

## 3. 全局改造基线

### 3.1 实拍配色与现有 token 映射

实拍取色为目测近似值，仅用于对齐观感；落地仍沿用仓库现有 token，不新增主题色。

| 语义 | 实拍观感 | 映射到现有 token | 使用动作 |
| --- | --- | --- | --- |
| 横幅奶油黄 | `#f2e2b0` 带浅色斜纹 | 新增局部常量 `BANNER_CREAM` | `YOUR TURN!` 横幅 |
| 标题黄 | `#ffd23f`，纯黑粗描边 | `#ffdc59` gold | 大字、`YOUR TURN!`、`EXPLODED!` |
| 墨线黑 | `#141210` | 沿用深描边色 | 所有描边、caption 条底 |
| 爆炸橙 | `#ff8a1e`，云团亮部 `#ffb347`，外描边 `#ffd84a` | `#ffb347` / `#ff5a3c` | 星爆、云团 |
| 火焰黄 | `#ffc93c` | `#ffdc59` | 火焰边框、`EXPLODED!` |
| 暗红 | `#6e1414` 至 `#3a0b0b` | 新增局部常量 `WIN_BG` | `WINNER` 背景、加载页 |
| 棕褐去饱和 | 桌面整体降到约 20% 饱和度 | 用 `ctx.filter` 或叠加色 | 爆炸后场景 |
| 危险红 | `#e8322a` | `#fc416a` | `NOPE!`、被取消牌 |
| 安全绿 | `#3fbf4f` | `#79ffdb` | 拆除牌、`PLAY` 按钮 |
| 洞见紫粉 | `#d86ad8` | `#dba8ff` | 预见未来牌面、毛臂 |
| 木桌暖橙 | `#e08a3c` 至 `#f0a850` | 牌桌底色 | 牌桌 |

### 3.2 缓动与节拍

沿用 `visual/animation.ts` 的 `EASE`，不引入新曲线。

| 用途 | 缓动 | 说明 |
| --- | --- | --- |
| 横幅滑入 / 卡牌飞行 | `outCubic` | 快起慢停 |
| 大字 / 标签弹入 | `outBack` | 过冲回弹，是「好玩」的来源 |
| 毛臂砸下 / 收拢 | `inCubic` | 慢起快收，制造重量 |
| 云团膨胀 / 退场 | `inOutCubic` | 先慢后快再慢 |
| 呼吸 / 漂浮 | `linear` 配正弦 | 余韵段使用 |

通用三段节拍（按进度 `p`）：

```
0.00 - 0.20  预备：压暗或聚光，手 / 卡 / 横幅入场
0.20 - 0.50  爆发：落点冲击、整屏切换、大字砸下
0.50 - 1.00  余韵：场景状态保留、文案停留、缓动退场
```

### 3.3 大字排版规范

- 字体：现有界面字体的最重字重，纯色填充 + 8 至 10px 纯黑外描边，无渐变、无投影。
- 颜色：默认标题黄 `#ffdc59`；打断类 `NOPE!` 用红色 `#e8322a` 配白色内描边。
- 变换：入场 `scale 0.6 -> 1.08 -> 1.0`（`outBack`），整体随机 -6 至 +6 度旋转；退场向上 14px 淡出。
- 长度：中文不超过 10 字，英文不超过 22 字符；超过时拆成两行并允许压在牌面上。
- 逐字入场：仅用于 `WINNER`、`YOUR TURN!`、先手仪式，每字延迟 40 至 60ms。
- 禁止：把牌名文字当标题（实拍中牌名只出现在三级 caption 与牌面上）。

### 3.4 四级文案组件规格

| 级别 | 位置 | 样式 | 时长 | 示例 |
| --- | --- | --- | --- | --- |
| 一级 全屏横幅 | 画面垂直居中，横向满宽 | 奶油黄斜纹带，左倾 2 度，高约画面 18% | 600 至 800ms | `YOUR TURN!` |
| 一级 全屏大字 | 画面顶部居中 | 白字黑描边，字高约画面 12% | 到退场 | `WINNER` |
| 二级 中屏大字 | 画面中部偏右或主体下方 | 黄字黑描边，两行内 | 1200 至 1600ms | `XXX HAS DRAWN AN EXPLODING KITTEN!` |
| 三级 caption 条 | 画面底部居中，手牌上方 | 深色 70% 透明圆角条，白字全大写 | 800 至 1400ms | `XXX PLAYS ATTACK` |
| 四级 头像标签 | 头像正上方 12px，带下指箭头 | 黑色圆角条，黄字或白字 | 700 至 1000ms | `XXX'S TURN`、`PLAYING...`、`REDIRECT TURN TO XXX` |

### 3.5 建议时长（与现有 `DUR` 对照）

| 动作 | 现有 `DUR` | 实拍观感 | 建议目标 | 说明 |
| --- | ---: | ---: | ---: | --- |
| deal | 尾延迟 + 320 | 约 1500 | 保持 | 单张 320ms 不变，补开局仪式为独立事件 |
| draw | 560 | 约 500 | 560 至 680 | 保留光柱与落手高亮 |
| play | 1500 | 约 1200 | 1100 至 1300 | 拖拽由 DOM 层承担，画布只演落桌与 caption |
| attack | 1160 | 约 1000 | 1000 至 1200 | 以 `REDIRECT TURN TO` 标签收尾 |
| skip | 1160 | 未取到 | 900 至 1100 | 待补帧后确认 |
| shuffle | 1160 | 约 900 | 900 至 1100 | 云团膨胀再消散，不宜拖长 |
| seeFuture | 1200 | 未取到 | 1400 至 1600 | 保留三张牌识读时间 |
| favor | 1160 | 未取到 | 1000 至 1150 | 待补帧后确认 |
| give | 860 | 约 800 | 860 至 1000 | 弧线飞行 |
| nope | 1100 | 约 1100 | 1000 至 1200 | 毛臂 + 大字 + 被取消牌留桌 |
| bomb | 1580 | 约 2200 | 1800 至 2200 | 含揭示段与反应段 |
| defuse | 1780 | 未取到 | 1600 至 1800 | 保持 |
| insert | 1450 | 约 1200 | 1200 至 1450 | 放回提示用三级 caption |
| boom | 1700 | 约 2400 | 2000 至 2400 | 五段整屏切换，不可跳过 |
| turn | 900 | 自己回合约 700 | 700 至 900 | 对手回合压到 600 |
| combo | 1160 | 约 1400 | 1200 至 1500 | 含悬停翻面与飞入 |
| win | 950 | 约 2500 | 1800 至 2400 | 领奖台需要落位与依次弹入 |

### 3.6 硬约束（改代码时必须保持）

1. 只读取 `AnimMeta` 的公开字段，不读取引擎状态；隐藏信息（预见未来、偷牌、交牌）只能画卡背。
2. 不改变任何游戏规则与判定；动画只负责表现。
3. `lowFx` 下减少粒子、关闭阴影模糊与色散，但保留整屏状态切换（爆炸、淘汰）。
4. `flash` 关闭时禁用全屏白闪，改用边框脉冲或局部星爆。
5. `bomb`、`boom`、`win` 不可点击跳过，其余可跳过。
6. 所有随机数使用确定性种子，保证同一帧序列可复现。
7. 四级文案组件统一收口到新文件，禁止各分支各写一套字号与位置。

---

## 4. 动作逐条提炼

每条格式：实拍分镜（标注来源与时间）→ 实拍要点 → 本仓库现状 → 改造点 → 代码提示词 → 生图 / 生视频提示词。

---

### 4.1 发牌 deal（含倒计时与先手仪式）

实拍分镜（实况 01:22 - 01:28、16:16 - 16:38；截图 02、03）

| 时间 | 画面 |
| --- | --- |
| 加载页 | 暗红底 + 橙黄火焰从底部升起，黑猫坐姿，标题 `EXPLODING KITTENS 2` 两行斜排，白字黄描边 |
| 倒计时 | 中央放大自己的电视猫头像，白色粗体数字 `5` 至 `0` 压在头像上，每次跳数头像弹一下；右下红色 `CANCEL` 按钮，右侧轮次信息框 |
| 发牌 | 桌面清空；四家手牌各 4 张从中央牌堆沿弧线飞到座位，交错约 70ms；落位后牌堆与 `EXPLODING KITTENS 2` 标志牌停在中央，炸弹计数箱从左侧滑入 |
| 先手仪式 | 桌面暖橙光，二级大字 `THE ONE WHO MAKES UNCOMFORTABLY LONG EYE CONTACT GOES FIRST!` 压在顶部两行；中央一台发光电视框里坐着一只大橘猫，彩带与纸屑从上方落下；随后三级 caption `THAT MEANS YOU, XXX` 出现，头像再弹一下 |

实拍要点

1. 开局不是一次性动画，而是「加载页 → 倒计时 → 发牌 → 先手仪式」四拍，每拍都有独立的画面重心。
2. 先手仪式用「整屏聚光 + 彩带 + 二级大字」替代普通的 `YOUR TURN!`，仪式感来自镜头语言而非粒子数量。
3. 发牌本身很克制：只有弧线飞行与落位，没有光效。

本仓库现状：`paintDeal` 已实现交错飞行（`i * 70ms`、320ms 单张）与 3 个金色拖尾方块；没有倒计时、先手仪式与计数箱。

改造点

1. 发牌期间牌堆持续「泵动」：每发一张 `scale 1.0 -> 1.06 -> 1.0`，并喷出 2 至 3 颗金色方粒（`lowFx` 减为 1 颗）。
2. 自己手牌位落牌后做 6px 上弹回位，并在手牌区扫过一道斜向光带（`alpha 0.12`，260ms）。
3. 新增独立的开局仪式演出（不复用 `deal` 时长）：中央头像放大 1.6 倍并加暖色径向光晕，二级大字两行逐字入场，顶部两侧落下 24 颗彩带（`lowFx` 8 颗）。
4. 倒计时如已有 DOM 实现，只补「每次跳数头像弹一下」的缩放，不新增画布逻辑。
5. 计数箱以静态资产形式常驻牌桌左侧，仅在首局出现时滑入一次。

代码提示词

> 修改 `apps/game-web/src/table/canvas/effects.ts` 的 `paintDeal`：保持交错 70ms 与 320ms 单张节奏。每张起发时牌堆 `scale` 用 `EASE.outBack` 弹到 1.06 再回 1.0，并在牌堆位置喷 3 颗金色方粒（`lowFx` 1 颗，确定性种子）；自己手牌位落牌后在 `seg(p, 0.7, 1)` 做 6px 上弹；发牌结束前 260ms 画一条从左到右的斜向光带（`alpha 0.12`）。另在 `visual/animation.ts` 新增 `intro` 特效类型（时长 2200，`skippable=false`），绘制函数 `paintIntro` 放在 `effects.ts`：中央头像 `scale 1.6` + 径向暖色光晕（半径 260，`alpha 0.28`），二级大字两行逐字 `outBack` 入场（每字 50ms），顶部两侧落 24 颗彩带（`lowFx` 8 颗，带 14px 正弦摆动与自转）。不读取任何引擎字段，文案通过 `meta.params.labels` 传入。

生图提示词

> Hand-drawn cartoon card game, opening ceremony keyframe: an oversized vintage TV set with a big orange cat sitting inside, warm spotlight and glowing halo, bold yellow two-line text with thick black outline across the top, rainbow streamers and confetti falling, wooden table with toy props below, flat saturated colors, thick ink outlines, playful chaotic party mood, 16:9

生视频提示词

> 2.5s cartoon game opening animation: camera pushes in on a glowing vintage TV box holding a chubby orange cat, warm orange light blooms, bold yellow headline text pops in letter by letter with bounce, colorful streamers fall from top, cat blinks and bounces once, then camera settles on a wooden card table, hand-drawn 2D style, thick black outlines, flat colors, snappy easing, 24fps

---

### 4.2 抽牌 draw

实拍分镜（实况 02:37 - 02:38；截图 05）

| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 抓牌 | 0 - 25% | 牌堆顶牌被抽起，牌堆位置亮起一道竖直白色光柱，光柱上下延伸并带细射线 |
| 飞行 | 25% - 75% | 卡牌沿弧线飞向抽牌者手牌，略微旋转回正 |
| 落手 | 75% - 100% | 卡牌插入手牌，该张牌描一圈白色高亮边并短暂停留 |

实拍要点

1. 抽牌的视觉锚点是牌堆上的**白色光柱**，不是拖尾粒子。
2. 落手后靠手牌高亮告诉玩家「抽到了哪张」，不需要额外大字。
3. 若抽到的是炸弹猫，抽牌动作会直接接 4.6 的揭示段，不单独播完落手。

本仓库现状：`paintDraw` 走 `flight`，卡背飞行到 50% 后翻正面，拖尾最多 3 颗，落点只有 6% 缩放脉冲。

改造点

1. 起手瞬间在牌堆位置画竖直光柱：宽 26px、高 120 至 180px，`outCubic` 展开，`alpha 0.9 -> 0`，叠加 4 条细射线。
2. 飞行弧线高度由 84 提到约 110，初始旋转 -0.12 回正到 0。
3. 落手后向 `env` 请求手牌槽位，给新牌描 2px 白色高亮边并保持到本次动作结束；`lowFx` 下改为 1px 静态描边。
4. 抽到炸弹时由 `animAdapter` 直接转 `bomb`，`draw` 只演前 25%。

代码提示词

> 修改 `paintDraw` 与 `flight`（`effects.ts`）：`seg(p, 0, 0.25)` 内在牌堆中心画竖直光柱（宽 26，高 `120 + 60 * outCubic(t)`，`alpha 0.9 * (1 - t)`）与 4 条旋转细射线（`lowFx` 关射线）。飞行弧高 110，旋转角改为 `-0.12 * (1 - ease)`。`seg(p, 0.75, 1)` 对新入手的牌调用 `env.handSlotOf(meta.targetPlayerId)` 描白色 2px 边（`lowFx` 1px 静态）。保持现有可见性判断：仅自己抽到且 `cards[0].visibility === 'self'` 时翻正面。

生图提示词

> Cartoon card game draw keyframe: a vertical beam of white light rising from a deck of red card backs on a wooden table, one card lifting off along an arc, hand of cards at the bottom edge with one card glowing white outline, thick ink outlines, flat warm colors, 16:9

---

### 4.3 通用出牌 play（拖拽、落桌、caption、高亮）

实拍分镜（实况 02:28 - 02:31、05:13 - 05:16、11:04 - 11:07；预告片 7.0s、11.0s；截图 05、13、14）

| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 拖拽 | 玩家操作 | 手牌被角色化指针（自己为白手套，其他为绿色三指手）抓住，牌放大到约 1.4 倍并随指针倾斜，牌离开扇形队列 |
| 落桌 | 0 - 20% | 牌飞到桌面中央，放大到约画面高度 26%，面朝上，轻微倾斜停留 |
| 标记 | 0 - 100% | 出牌者头像上方弹出 `PLAYING...` 黑色小标签；底部 caption 条显示 `XXX PLAYS <牌名>` |
| 聚焦 | 10% - 50% | 出牌者头像描一圈黄色高亮边，其余头像保持原样；画面不整体压暗 |
| 退场 | 80% - 100% | 牌飞向弃牌堆，caption 淡出 |

实拍要点

1. **不压暗整屏**。实拍中出牌阶段牌桌亮度基本不变，靠「牌变大 + caption + 头像黄边」建立焦点；只有爆炸与 NOPE 这类打断事件才整屏压暗。
2. 牌面中央停留时间较长，是给对手读牌的时间，不要急于飞走。
3. 牌名只出现在 caption 与牌面上，**没有专属台词大字**。v1 文档提出的「每张牌一句荒诞台词」属于官方商店文案与预告片字幕，实况牌桌内并未出现，改造时不要照搬，否则会与 caption 体系冲突。
4. 预告片中的 `THINK YOU'RE SAFE?` 等大字是宣传片字幕，不属于牌桌 UI。

本仓库现状：`paintPlay` 已有压暗、幽灵残影、心跳、金色阴影与牌名标题文字。

改造点

1. 去掉整屏压暗（或压到 `alpha <= 0.12`），改为中央径向暖光（半径 220，`alpha 0.16`）+ 出牌者头像黄色高亮边。
2. 牌名标题文字替换为底部 caption 条：`XXX PLAYS <牌名>`，深色 70% 圆角条 + 白字，`outCubic` 上滑 8px 入场。
3. 出牌者头像上方补 `PLAYING...` 小标签（700ms），与 caption 同时出现。
4. 入场镜头缩放由 1.08 降到 1.04，避免整屏晃动的廉价感。
5. 组合牌（`comboCount > 1`）走 4.10 分支。

代码提示词

> 修改 `paintPlay`（`effects.ts`）：移除或把全屏压暗降到 `alpha <= 0.12`；`seg(p, 0.1, 0.5)` 内对出牌者头像（`env.seatOf(meta.sourcePlayerId)`）描 4px 黄色 `#ffdc59` 高亮边并做 1.02 倍脉冲；底部安全区绘制 caption 条（圆角 10、高 34、底色 `rgba(20,18,16,0.72)`、白字 18px，内容 `labels[0]` 或 `<名> PLAYS <牌名>`，`seg(p, 0, 0.15)` 上滑 8px 入场，`seg(p, 0.85, 1)` 淡出）；出牌者头像上方 12px 绘制 `PLAYING...` 黑底黄字小标签（700ms）。删除原牌名大字。保留现有退场飞向弃牌堆。

生图提示词

> Hand-drawn cartoon card game table moment: a single card enlarged in the center of a warm wooden table, slight tilt, a player avatar framed in a vintage TV glowing with yellow outline, dark caption bar at the bottom reading "PLAYS ATTACK", thick ink outlines, flat saturated colors, cozy props around, 16:9

---

### 4.4 回合 turn（YOUR TURN 横幅、回合标签、REDIRECT TURN）

实拍分镜（实况 01:39、02:32、10:14 - 10:15、10:44、10:50、14:35；截图 04）

| 变体 | 画面 |
| --- | --- |
| 自己回合 | 横向满宽的奶油黄横幅从画面中部滑入并轻微左倾，表面有浅色斜纹；左侧 `YOUR TURN!` 黄字黑粗描边（约 64px），右侧站着一个红色猫牌角色（红卡背 + 黄色猫脸 + 感叹号）；横幅上下边缘略透明，能透出桌面；约 0.6s 后向另一侧滑出 |
| 对手回合 | 对方头像正上方弹出黑色圆角小标签 `XXX'S TURN`，黄字，下方一枚小箭头指向头像；约 0.8s 后消失 |
| 被攻击 / 回合重定向 | 头像上方弹出黑色圆角标签 `REDIRECT TURN TO XXX`，样式同回合标签，停留更久（约 1.2s） |
| 回合切换的其他变化 | 当前玩家头像轻微上浮 2px；无其他特效 |

实拍要点

1. `YOUR TURN!` 是唯一带插画的横幅：底色奶油黄、带斜纹、带角色，不是深色胶囊。
2. 横幅是「滑过」而不是「展开再收合」，总时长控制在 0.6 至 0.8s。
3. 对手回合只有一个四级小标签，非常克制。

本仓库现状：`paintTurn` 只有 540px 胶囊横幅展开与文案，自己回合与对手回合没有层级差别。

改造点

1. 自己回合改为实拍横幅：满宽、高 18%、左倾 2 度、奶油黄斜纹底、左侧 `YOUR TURN!` 逐字弹入、右侧绘制红色猫牌角色（简化矢量即可）。
2. 横幅入场 `x: -100% -> 0`（`outCubic`，180ms），停留 320ms，出场 `x: 0 -> 100%`（`inCubic`，160ms）。
3. 对手回合改为头像上方黑色小标签 + 下指箭头，时长 700ms。
4. 新增 `redirect` 文案变体：同一标签组件，文案 `REDIRECT TURN TO XXX`，时长 1200ms。
5. 删除原胶囊横幅分支。

代码提示词

> 重写 `paintTurn`（`effects.ts`）：`meta.params.mine` 为真时绘制满宽横幅（`h = 0.18 * H`，整体 `rotate(-2deg)`，底色 `#f2e2b0`，叠 45 度浅色斜纹，`alpha 0.94`），左侧逐字 `outBack` 入场 `YOUR TURN!`（字号 64、填充 `#ffd23f`、描边 10 `#141210`），右侧绘制红色猫牌角色（圆角矩形 + 两只尖耳 + 黄色猫脸 + 感叹号）。时间轴：0-0.22 入场 `outCubic`，0.22-0.72 停留，0.72-1 出场 `inCubic`。非自己回合改画头像上方小标签（宽按文本、高 26、圆角 13、底色 `#141210`、黄字 14px、下方 6px 三角箭头指向头像），`outBack` 弹入。新增 `meta.params.redirectTo` 时使用 `REDIRECT TURN TO <名>` 文案并延长到 1200ms。移除原胶囊横幅。

生图提示词

> Hand-drawn cartoon card game UI: a wide cream-yellow diagonal-striped banner sliding across the middle of a warm wooden card table, bold yellow text "YOUR TURN!" with thick black outline on the left, a cute red card character with a yellow cat face standing on the right side of the banner, slight tilt, flat colors, thick ink outlines, playful party game, 16:9

---

### 4.5 休想 nope（毛臂砸牌 + 大字 + 连锁）

实拍分镜（实况 01:54 - 01:56、02:06 - 02:09、22:18 - 22:20；预告片 12.5s、13.0s；截图 06）

| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 伸手 | 0 - 30% | 一条紫粉色毛臂（带粉色毛边袖口）从画面上方或右侧伸入，手里捏着一张红色 `NOPE` 卡（红底、黄色放射纹、白字） |
| 砸下 | 30 - 45% | 毛臂以 `inCubic` 砸向桌面中央，卡片拍在被取消的牌旁边，桌面产生一圈白色冲击线 |
| 大字 | 40 - 100% | 画面中部偏左弹出 `NOPE!` 红色大字（白内描边 + 黑外描边，整体 -8 度旋转，`outBack` 1.6 -> 1.0），停留约 0.8s 后随毛臂一起消失 |
| 留桌 | 全程 | 被取消的牌保留在桌面，`NOPE` 红卡停在它右侧；底部 caption 切为 `XXX PLAYS NOPE` |
| 连锁 | 第二层起 | 再次出现毛臂与 `NOPE!`，字号与旋转略增；实拍中未出现颜色变化，连锁层级用字号与堆叠张数表达即可 |

实拍要点

1. NOPE 是**打断演出**：用一条夸张的毛臂把红卡「拍」到桌上，再补一个漫画大字，全程约 1.1s。
2. 没有印章、没有撕裂纹、没有色散错位。
3. 被取消的牌不被移除，只是旁边多了一张红卡。
4. 预告片中同样镜头出现在 12.5s（粉色毛手拍下）与 13.0s（`NOPE!` 大字）。

本仓库现状：`nope` 分支已有灰牌、斜线、冲击环、印章砸入、残影、抖动、色散（深度 > 1）；印章固定从右侧 `(900, 120)` 飞入。

改造点

1. 用毛臂替代印章：绘制圆角粗臂（紫粉 `#d86ad8` 主体 + 粉色毛边袖口），起点取反制者座位方向，终点为桌面中央偏右 `(deck.x + 60, deck.y + 20)`。
2. 毛臂到位后绘制 `NOPE!` 红色大字（字号 72，白描边 6 + 黑描边 10，旋转 -8 度），位置 `(cx - 120, cy - 40)`。
3. 去掉灰牌与斜线，保留冲击环；去掉色散与屏幕撕裂。
4. 连锁第二层起字号 +10%、旋转 -12 度，并在 `NOPE` 卡旁多叠一张红卡。
5. caption 切为 `XXX PLAYS NOPE`。

代码提示词

> 修改 `paintAction` 的 `nope` 分支（`actionSequence.ts`）：删除印章、灰牌、斜线、色散与横向撕裂。`seg(p, 0, 0.3)` 绘制毛臂从 `env.seatOf(meta.sourcePlayerId)` 方向（为空时从画面顶部中央）伸向桌面 `(deckX + 60, deckY + 20)`，用 `EASE.inCubic` 位移；毛臂为粗圆角路径，主色 `#d86ad8`，袖口一圈 `#ff9ad5` 毛边（三角锯齿 8 个）。`seg(p, 0.3, 0.45)` 在落点画一圈白色冲击线（半径 20 到 90，`alpha 0.9 -> 0`）。`seg(p, 0.4, 1)` 绘制 `NOPE!`（字号 72，填充 `#e8322a`，白描边 6，黑描边 10，整体 `rotate(-8deg)`，`outBack` 从 1.6 缩到 1.0）。`params.counterDepth > 1` 时字号乘 `1 + 0.1 * (depth - 1)`，旋转 `-8 - 4 * (depth - 1)` 度，并在红卡右侧叠画 `depth - 1` 张偏移 10px 的红卡。caption 用 `labels` 中的 `PLAYS NOPE`。

生图提示词

> Hand-drawn cartoon card game keyframe: a giant purple furry arm with a pink fluffy cuff slamming a red "NOPE" card onto a wooden table, huge red comic text "NOPE!" with white and black outline tilted slightly, shock lines around impact, a cancelled card sitting underneath, thick ink outlines, flat saturated colors, chaotic party mood, 16:9

生视频提示词

> 1.2s cartoon counter-attack animation: a huge purple furry arm swings in from the top right holding a red card, slams it down onto a wooden card table with a white impact ring, bold red "NOPE!" text pops with overshoot and slight rotation, arm retracts, card stays on table, hand-drawn 2D, thick black outlines, flat colors, snappy timing, 24fps

---

### 4.6 抽到炸弹 bomb（揭示段）

实拍分镜（实况 12:45.0 - 12:47.0；截图 07、08）

| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 抓牌 | 0 - 15% | 绿色三指手从牌堆顶抓出一张牌向上提起，牌堆顶露出红色牌背 |
| 头像反应 | 10 - 25% | 抽牌者的电视猫头像整台弹到画面中央放大（约 1.8 倍），轻微前倾 |
| 揭示 | 25 - 55% | 画面四周压暗到深棕（暗角收拢），黑底 `EXPLODING KITTEN` 卡以白框大卡形式出现在中央偏左（约画面高度 42%），右侧两行黄色黑描边大字 `XXX HAS DRAWN AN EXPLODING KITTEN!` |
| 定格 | 55 - 70% | 大卡轻微呼吸缩放，暗角保持，等待玩家反应 |
| 衔接 | 70 - 100% | 直接进入 4.7 的爆炸段，不单独退场 |

实拍要点

1. 抽到炸弹是**「暗角 + 大卡 + 两行大字」**的定格画面，而不是抖动与闪白。
2. 头像先整台弹出来做「啊哦」的反应，再揭示卡片。
3. 暗角是深棕色而不是纯黑，保留桌面木纹的暖调。

本仓库现状：`paintBombSequence` 的 `bomb` 分支已实现抽出、暗角、抖动、闪白、放射线、冲击环、炸弹回弹与标题。

改造点

1. 暗角改为深棕 `rgba(40, 22, 12, 0.78)`，中心留出椭圆亮区给大卡与文案。
2. 抽牌者头像整台弹出：`scale 1.0 -> 1.8`（`outBack`），位置移到中央上方，持续到爆炸段。
3. 大卡入场：`scale 0.6 -> 1.0` + 轻微 `rotate(-3deg)`，白框 6px，卡下方投影加重。
4. 二级大字两行右对齐排在卡片右侧，逐字入场。
5. 删除抖动、闪白、放射线与「炸弹来袭！」标题，这些由 4.7 承担。

代码提示词

> 修改 `paintBombSequence` 的 `bomb` 分支（`bombSequence.ts`）：`seg(p, 0, 0.15)` 画绿色三指手从牌堆提牌；`seg(p, 0.1, 0.25)` 把 `meta.sourcePlayerId` 对应头像以 `EASE.outBack` 从 1.0 弹到 1.8 并移到中央偏上；`seg(p, 0.2, 0.55)` 画深棕径向暗角（`rgba(40,22,12,0.78)`，椭圆中心留空）；`seg(p, 0.25, 0.55)` 大卡从 0.6 弹到 1.0、`rotate(-3deg)`、白框 6px；`seg(p, 0.3, 0.6)` 在卡片右侧逐字渲染两行大字（内容取 `meta.params.labels[0]`，黄字黑描边 10）。`seg(p, 0.55, 0.7)` 大卡做 `1 + 0.03 * sin(π * t)` 呼吸。删除抖动、闪白、放射线与标题。

生图提示词

> Hand-drawn cartoon card game reveal: dark brown vignette closing around a wooden table, a black "EXPLODING KITTEN" card with white border floating at center-left, two lines of bold yellow text with thick black outline on the right reading "HAS DRAWN AN EXPLODING KITTEN!", an oversized vintage TV with a shocked cat peeking from the top, thick ink outlines, flat warm colors, 16:9

---

### 4.7 爆炸淘汰 boom（五段整屏切换，不可跳过）

实拍分镜（实况 12:46.6 - 12:51.8、10:42.8 - 10:45.2；预告片 22.0 - 27.0；截图 08）

| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 1 星爆 | 0 - 8% | 亮黄橙色星形爆裂填满中央，外圈粗黄描边，速度线向四周放射 |
| 2 云团 | 8% - 30% | 巨大橙色漫画云团（粗黄色描边）膨胀铺满整屏，云团内部为纯橙 |
| 3 速度线 | 30% - 42% | 画面切为红橙放射速度线，中央爆炸猫卡以橙色发光边框居中，随后拉近 |
| 4 火焰框 | 42% - 78% | 四周升起粗描边火焰边框；背景为压暗的棕褐桌面；中央左侧是带橙色发光边的爆炸猫卡，右侧是一只黑白死猫（X 眼、白描边、龇牙）；底部居中二级大字 `XXX EXPLODED!`（黄字黑描边） |
| 5 去饱和 | 78% - 100% | 画面整体去饱和成棕褐（约 20% 饱和度），死猫与卡片保留；底部 caption 切为 `XXX HAS BEEN ELIMINATED!`；被淘汰者座位头像换成白框黑猫遗像，左上角玩家条头像同步换成黑猫 X 眼；火焰框淡出 |

实拍要点

1. 五段全部是**整屏状态切换**，每段 0.2 至 0.8s，靠色块与描边区分，不依赖粒子。
2. 火焰边框只包住画面四边，不遮挡中央主体。
3. 淘汰文案分两条：先 `EXPLODED!`（二级大字），再 `HAS BEEN ELIMINATED!`（三级 caption），两条不同时出现。
4. 死猫是固定的黑白立绘，不是被炸碎的头像碎片。
5. 预告片 26.0s 还给了死猫面部特写推镜，可作为可选强化。

本仓库现状：`boom` 分支已有闪白、震屏、火核、48 粒子、手牌散落、印章与标题「轰！被淘汰了」。

改造点

1. 按五段重排时间轴，删除闪白、震屏、印章、粒子飞溅与「轰！被淘汰了」。
2. 段 2 云团用多圆叠加路径 + 12px 黄色描边，`inOutCubic` 膨胀到覆盖整屏。
3. 段 4 火焰边框：沿四边绘制锯齿火焰带（高 60 至 90px），双色（外 `#ff8a1e`、内 `#ffc93c`），带 2 帧抖动。
4. 段 5 去饱和：对已绘制的牌桌层整体降饱和（`ctx.filter = 'saturate(0.2)'` 或叠加半透明棕褐层），保持到下一动作。
5. 座位头像切换为白框黑猫遗像（X 眼、龇牙），左上角玩家条同步。
6. 不可跳过，`skippable=false` 保持。

代码提示词

> 重写 `paintBombSequence` 的 `boom` 分支（`bombSequence.ts`），时间轴：`0-0.08` 星爆（中央 12 尖星路径，填充 `#ffb347`，描边 `#ffd84a` 10px，外圈速度线 16 条）；`0.08-0.30` 云团（8 个圆叠加成云形，填充 `#ff8a1e`，描边 `#ffd84a` 12px，`inOutCubic` 从 0.2 倍放大到覆盖整屏）；`0.30-0.42` 红橙放射速度线背景 + 爆炸猫卡居中带橙色发光边；`0.42-0.78` 火焰边框（四边锯齿火焰带，外 `#ff8a1e` 内 `#ffc93c`，高 60 至 90px，`lowFx` 用平滑波浪替代锯齿）+ 棕褐压暗桌面 + 左侧爆炸猫卡（橙色发光边）+ 右侧黑白死猫立绘（X 眼、龇牙、白描边）+ 底部二级大字 `labels[0]`（`EXPLODED!`）；`0.78-1` 对背景层降饱和（叠加 `rgba(90,60,35,0.35)` 或 `filter: saturate(0.2)`），底部 caption 切为 `labels[1]`（`HAS BEEN ELIMINATED!`），被淘汰者头像与玩家条切换为黑猫遗像（`scale` 从 1.1 弹到 1.0）。删除闪白、震屏、粒子、印章与旧标题。`skippable=false`。

生图提示词（阶段 4）

> Hand-drawn cartoon card game elimination keyframe: thick orange and yellow comic flames framing the screen edges, dark sepia wooden table behind, an "EXPLODING KITTEN" card with glowing orange border on the left, a black-and-white dead cat with X eyes and fangs on the right, bold yellow text "EXPLODED!" with heavy black outline at the bottom, thick ink outlines, flat colors, dramatic but goofy, 16:9

生视频提示词

> 2.4s cartoon explosion sequence: bright yellow starburst flash, orange comic explosion cloud with yellow outline fills the screen, red-orange speed lines, then thick cartoon flames rise around the frame revealing a sepia table, a glowing bomb card and a dead black cat with X eyes, bold yellow "EXPLODED!" text pops at bottom, finally the scene desaturates and a caption reads "HAS BEEN ELIMINATED!", hand-drawn 2D, thick outlines, flat colors, 24fps

---

### 4.8 拆除 defuse 与 放回 insert

实拍分镜（实况 10:42 - 10:54；截图 09）

| 阶段 | 画面 |
| --- | --- |
| 拆除（未取到完整帧） | 实拍中爆炸后玩家使用拆除卡，画面从火焰框直接进入放回流程；牌面为绿色 `DEFUSE` 卡。具体剪线 / 吸火演出待补帧 |
| 放回提示 | 底部 caption 显示 `XXX IS PLAYING THE <牌> BACK IN THE DECK`；桌面中央放大展示炸弹卡，手牌区亮起可用位置 |
| 放回交互 | 玩家把炸弹卡拖到牌堆的某个位置，牌堆在插入点裂开一条缝，卡片滑入后牌堆合拢 |
| 完成 | 被淘汰状态不出现，火焰框淡出，画面恢复饱和 |

实拍要点

1. 放回阶段是「拖拽插入牌堆」，不是独立的全屏槽位面板。
2. 文案用三级 caption 说明动作，不弹大字。

本仓库现状：`defuse` 分支与 `paintInsert`（调用 `insertion`）均已实现完整流程；`insert` 为横向槽位面板。

改造点

1. `insert` 保留现有面板，但把文案改为三级 caption 风格（深色圆角条 + 白字），并显示 `正在放回第 X 张`。
2. 插入瞬间牌堆在插入点做 4% 横向压缩回弹，新插入的牌描金色脉冲边 2 次。
3. 选中槽位上方加金色倒三角指针，槽位下方加 1 到 N 的刻度数字（10px，`alpha 0.55`）。
4. `defuse` 保留现有剪线与仪表盘，但把转色改为实拍的「火焰框淡出 + 恢复饱和」，并去掉 `DEFUSED!` 大字的投影，改成黄字黑描边。

代码提示词

> 修改 `paintInsert`（`effects.ts`）与 `insertion.ts`：槽位上方绘制金色倒三角指针（`y` 偏移 3px 正弦轻浮），槽位下方绘制 1 到 N 刻度数字（10px、`alpha 0.55`）；`p >= 0.8` 时槽位整体 `scaleX(0.96) -> 1` 的 `outBack` 回弹，新插入卡牌描边做 2 次金色脉冲；顶部与底部文字改用 caption 条样式（圆角 10、高 30、底色 `rgba(20,18,16,0.72)`、白字 16px）。`defuse` 分支保留剪线与仪表盘，`DEFUSED!` 改为 `#ffd23f` 填充 + 10px 黑色描边、去掉 `shadowBlur`；`t` 越过 0.44 时让火焰框 `alpha` 在 300ms 内降到 0，并把背景饱和度恢复。不改变任何槽位几何与判定。

生图提示词

> Hand-drawn cartoon card game insert screen: a row of red card backs as insertion slots on a wooden table, one slot highlighted with a golden triangle pointer and small numbers under each slot, a black bomb card sliding into the gap, dark caption bar below, thick ink outlines, flat warm colors, 16:9

---

### 4.9 洗牌 shuffle（漫画云团）

实拍分镜（实况 06:42 - 06:46、05:13 - 05:16；预告片 14.5 - 16.0；截图 10、13）

| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 预告 | 0 - 20% | 底部 caption `XXX IS ABOUT TO SHUFFLE!`，绿色三指手在牌堆上做抓取动作 |
| 云团 | 20% - 55% | 牌堆上方直接长出一朵白色漫画云团（多个圆叠加、粗黑描边、底部投影），`outBack` 膨胀到约牌堆 2.5 倍 |
| 消散 | 55% - 100% | 云团缩小并轻微上飘后消失，牌堆弹一下 |
| 预告片变体 | — | 预告片 14.5 至 16.0s 出现多只带眼睛的白色云团生物从桌面飞过，可作为可选强化 |

实拍要点

1. 没有两叠牌交错，也没有循环箭头；视觉记忆点就是那朵白云。
2. 云团是纯白填充 + 纯黑描边，与场景色板形成强对比。

本仓库现状：`shuffle` 分支有合拢、交错、合拢弹跳与旋转循环箭头。

改造点

1. 用云团替代交错洗牌与循环箭头：8 个圆叠加成云形，纯白填充 `#ffffff`，黑色描边 8px，底部加深灰投影。
2. 云团中心在牌堆上方 20px，`outBack` 从 0.2 倍膨胀到 2.5 倍，停留 200ms 后 `inCubic` 缩回 0.6 倍并上飘 24px 淡出。
3. 云团内部加 2 至 3 条淡灰弧线表示翻滚（`lowFx` 关闭）。
4. 云团出现时牌堆做一次 6% 压缩回弹。
5. caption 用 `XXX IS ABOUT TO SHUFFLE!`。

代码提示词

> 修改 `paintAction` 的 `shuffle` 分支（`actionSequence.ts`）：删除交错摆动与循环箭头。`seg(p, 0.2, 0.55)` 在牌堆上方 20px 绘制云团（8 个半径 26 至 44 的圆按固定偏移叠加，填充 `#ffffff`，描边 `#141210` 8px，`outBack` 从 0.2 倍放大到 2.5 倍），内部画 3 条淡灰弧线（`lowFx` 关闭）；`seg(p, 0.55, 1)` 缩回 0.6 倍、上飘 24px、`alpha -> 0`。云团膨胀时牌堆 `scale(1.06, 0.94) -> 1` 回弹。caption 用 `labels[0]`（`IS ABOUT TO SHUFFLE!`）。

生图提示词

> Hand-drawn cartoon card game keyframe: a fluffy white comic cloud with thick black outline puffing up on top of a deck of red card backs on a wooden table, tiny motion arcs inside the cloud, soft shadow, flat colors, thick ink outlines, playful party game, 16:9

---

### 4.10 偷牌与猫咪组合 combo / steal

实拍分镜（实况 03:10 - 03:12.5、17:41 - 17:45、19:13 - 19:20；截图 10、11）

| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 选中 | 0 - 15% | 目标头像叠一枚粉色甜甜圈贴纸（粉色糖霜 + 彩色糖粒），底部 caption `XXX STEALS A CARD FROM YYY` |
| 悬停 | 15 - 45% | 一张超大卡背（约画面高度 38%）出现在目标头像上方，轻微上下浮动 |
| 翻面 | 45 - 65% | 卡背水平翻转成正面（偷到的牌），卡面亮起白边，停留约 400ms |
| 飞入 | 65 - 100% | 卡片缩小沿弧线飞入偷牌者手牌，手牌该张牌描白边高亮；甜甜圈贴纸消失 |

实拍要点

1. 偷牌与查看类动作统一用「大卡悬停 + 翻面」表达，而不是三张牌排开。
2. 偷到什么是公开的：翻面时所有人都能看到牌面（实拍中翻出的是彩虹 `SHUFFLE` 卡）。
3. 目标头像用贴纸而不是描边做标记。

本仓库现状：`paintPlay` 的 `comboCount > 1` 分支是扇形展开 + 回收 + 飞向目标；`paintTransfer` 负责交牌弧线。

改造点

1. 两张相同猫牌组合改为上述四段；三张与五张组合沿用同一套，仅在悬停时并排多张卡背（最多 3 张）。
2. 目标头像贴纸：粉色圆环 + 白色高光 + 8 颗彩色糖粒，`outBack` 弹入。
3. 翻面用 `scaleX` 过 0 实现，翻到正面时叠加 26px 高光扫带。
4. 偷到的牌面仅在 `meta.cards[0].visibility !== 'hidden'` 时显示，否则翻面后仍为卡背并加一个问号。
5. caption 使用 `XXX STEALS A CARD FROM YYY`。

代码提示词

> 修改 `paintPlay` 的组合分支（`effects.ts`）与 `paintTransfer`：组合出牌改为四段：`0-0.15` 在目标头像画甜甜圈贴纸（外径 30、内径 12、粉色 `#ff7ea9`、8 颗糖粒，`outBack` 弹入）；`0.15-0.45` 在目标上方画超大卡背（高 `0.38 * H`，白边 6px，`y` 做 ±6px 正弦浮动）；`0.45-0.65` 用 `scaleX` 过 0 翻面，翻正时叠加 26px 高光扫带，牌面仅在 `visibility !== 'hidden'` 时绘制，否则画卡背加问号；`0.65-1` 缩小沿弧线飞入 `meta.sourcePlayerId` 手牌并高亮。caption 用 `labels[0]`。删除原扇形展开与飞向目标逻辑。

生图提示词

> Hand-drawn cartoon card game keyframe: an oversized card floating above a player's vintage TV avatar and flipping from back to face, a pink frosted donut sticker on the avatar, dark caption bar reading "STEALS A CARD FROM", wooden table with toys, thick ink outlines, flat saturated colors, 16:9

---

### 4.11 攻击 attack（实拍仅见结果标签，爪击演出待补帧）

实拍分镜（实况 10:50 - 10:51；截图 04）

| 阶段 | 画面 |
| --- | --- |
| 出牌 | 黄色爆炸纹 `ATTACK` 卡落在桌面中央，caption `XXX PLAYS ATTACK` |
| 结果标签 | 目标头像上方弹出黑色圆角标签 `REDIRECT TURN TO XXX`，停留约 1.2s，同时目标头像轻微上浮 |
| 爪击 / 拍打演出 | 待补帧。预告片与商店文案提到「拍打对手屏幕」，实况取样窗口内未命中 |

本仓库现状：`paintAction` 的 `attack` 分支已有红箭头、三道爪痕、命中环、金色火花与 `×2` 徽章。

改造点

1. 保留现有爪痕与徽章，但把结尾统一到实拍的 `REDIRECT TURN TO XXX` 标签，与 4.4 共用组件。
2. 目标头像受击时做 3 次衰减水平抖动（幅度 6px、周期 90ms）。
3. 去掉「释放千年背毛」这类台词，改为 caption `XXX PLAYS ATTACK`。
4. 连击层数用徽章 `×N` 表达，不加额外颜色。

代码提示词

> 修改 `paintAction` 的 `attack` 分支（`actionSequence.ts`）：保留爪痕、命中环与金色火花；命中窗口 `seg(p, 0.42, 0.62)` 内让目标头像做 3 次衰减水平抖动（`6px * (1 - hit) * sin(hit * 3π)`）；徽章文字改为 `×N`（`N = max(2, comboCount)`）；`seg(p, 0.6, 1)` 在目标头像上方绘制与 `paintTurn` 共用的黑色小标签 `REDIRECT TURN TO <名>`（时长 1200ms）；删除原台词逻辑。caption 用 `labels[0]`。

生图提示词

> Hand-drawn cartoon card game attack keyframe: three bold red cat claw slashes flying across a wooden table toward a player's vintage TV avatar, hit burst ring and golden sparks, red "x2" badge bouncing above the avatar, thick ink outlines, speed lines, flat saturated colors, 16:9

---

### 4.12 跳过 skip（待补帧）

实拍分镜：未取到完整帧。实拍中跳过牌为青色牌面，出牌后直接切换回合标签。

本仓库现状：`skip` 分支已有挥爪 + 「拜拜～」+ 青色扫条 + 脉冲。

改造点

1. 保留挥爪与青色扫条，但把台词「拜拜～」去掉，改为 caption `XXX PLAYS SKIP`。
2. 扫条改为右倾 12 度的斜切条，前后各一条 2px 白色残影线。
3. 目标头像在扫条经过时下沉 3px 后 `outBack` 回位。
4. 结束后直接接 `YOUR TURN!` 或对手回合标签。

代码提示词

> 修改 `paintAction` 的 `skip` 分支（`actionSequence.ts`）：删除「拜拜～」文字；扫条窗口 `seg(p, 0.1, 0.4)`，绘制时 `rotate(12deg)`，前后各画一条 2px 白色残影线；扫条经过时目标头像 `translateY(3 * sin(sw * π))`，`seg(p, 0.42, 0.62)` 用 `outBack` 回位。caption 用 `labels[0]`。保留挥爪动作与青色 `#5ef2ff` 主色。

生图提示词

> Hand-drawn cartoon card game skip keyframe: a cyan diagonal energy bar sweeping across a player's vintage TV avatar with bold "SKIP" text, a cute cartoon cat paw waving with motion lines, thick ink outlines, flat vibrant cyan accent on a warm wooden table, 16:9

---

### 4.13 预见未来 seeFuture（实拍仅见大卡牌面，翻牌过程待补帧）

实拍分镜（预告片 10.0 - 10.5s；截图 14）

| 阶段 | 画面 |
| --- | --- |
| 大卡展示 | 粉色 `SEE THE FUTURE` 卡（三只眼睛图案）以白框大卡形式出现在画面左侧，约画面高度 40% |
| 三张牌翻面 | 待补帧 |

本仓库现状：`seeFuture` 分支已具备压暗、三张牌飞位、翻面、静止、收起，并带「仅你可见」徽章。

改造点

1. 保持三张牌流程，压暗改为深棕暗角（与 4.6 一致），不用紫色雾光。
2. 翻面加 26px 高光扫带；翻正后牌下方 12px 显示牌名小标（14px）。
3. 顶部不加大字，底部用 caption `XXX PLAYS SEE THE FUTURE`。
4. 三张牌全部翻完后在中央补一圈白色冲击环。
5. 非本人视角只画卡背，保持现有防泄密逻辑。

代码提示词

> 修改 `paintAction` 的 `seeFuture` 分支（`actionSequence.ts`）：背景压暗改为深棕径向暗角（`rgba(40,22,12,0.7)`）；在翻面窗口内给当前牌加随 `flip` 移动的高光扫带（宽 26、`alpha 0.35`、`lowFx` 关闭）；翻正后牌下方 12px 显示牌名（14px、`#fff3da`）；三张翻完后中央补一圈白色冲击环（半径 60 到 150）；底部 caption 用 `labels[0]`。`meta.cards` 为空时保持只画卡背。

生图提示词

> Hand-drawn cartoon card game "see the future" moment: three cards floating in a row over a dark sepia wooden table, flipping from red backs to faces with a moving highlight band, one pink card with three eyes glowing, thick ink outlines, flat saturated colors, mysterious but playful, 16:9

---

### 4.14 恩惠 favor 与交牌 give（待补帧）

实拍分镜：未取到完整帧。可参考的相邻画面只有偷牌类动作中绿色三指手从对方手牌抽走一张并飞向施放者（06:53 - 06:54），未见光束或爱心特效。

本仓库现状：`favor` 分支有光束、流动光点、12 颗爱心、猫头与双爪；`paintTransfer` 有弧线、拖尾、落地冲击环。

改造点

1. 删除光束、爱心与猫头：实拍中恩惠是「一只绿手伸进对方手牌拿走一张」，与偷牌共用飞行逻辑。
2. 保留 `paintTransfer` 弧线与落地冲击环，落点补 4 颗金色角星（`lowFx` 2 颗）。
3. 接收方头像在 0.76 至 1.0 区间上弹 5px。
4. caption 用 `XXX ASKS YYY FOR A CARD` / `YYY GIVES A CARD TO XXX`。

代码提示词

> 修改 `paintAction` 的 `favor` 分支（`actionSequence.ts`）：删除光束、爱心、猫头与双爪；改为绿色三指手从目标手牌位置抓出一张卡（`0-0.3`），随后交给 `paintTransfer` 沿弧线飞向施放者（`0.3-0.9`），落点补 4 颗金色角星（`lowFx` 2 颗），接收方头像 `outBack` 上弹 5px。caption 用 `labels[0]`。

生图提示词

> Hand-drawn cartoon card game keyframe: a green three-fingered cartoon hand pulling one card out of another player's fanned hand on a wooden table, card arcing toward the caster with a golden dot trail, thick ink outlines, flat warm colors, 16:9

---

### 4.15 胜利 win（WINNER 领奖台）

实拍分镜（实况 15:18 - 15:21；截图 12）

| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 背景 | 0 - 100% | 暗红散景背景（`#6e1414` 至 `#3a0b0b`，散布虚化圆点），底部一排橙黄火焰 |
| 标题 | 0 - 15% | 顶部居中 `WINNER` 白色粗体大字，黑描边，整体略上浮 |
| 领奖台 | 10 - 70% | 四条竖向旗帜领奖台依次弹入：`1ST` 最高居中（金黄旗面，胜者电视猫站在顶端），`2ND` 左侧（银蓝旗面），`3RD` 右侧（铜橙旗面），`4TH` 最左（深灰旗面，黑猫）；每条旗面印名次白字，底部带三角缺口 |
| 退场 | 80 - 100% | 右下角出现绿色 `BACK TO MAIN MENU` 按钮，停留等待 |

实拍要点

1. 胜利不是「头像飞到中央」，而是**名次领奖台**：所有玩家的猫按名次站上旗面。
2. 配色是暗红 + 金黄 + 火焰，与牌桌的木色完全不同，形成「谢幕」感。
3. 没有彩带、没有皇冠。

本仓库现状：`paintWin` 有压暗、头像飞行与光晕、逐字 WINNER、胜者名条。

改造点

1. 背景改为暗红散景（`#6e1414` 径向渐变 + 24 个虚化圆点），底部火焰带高 90px。
2. 顶部 `WINNER` 白色 96px，黑描边 12，逐字 `outBack` 入场。
3. 四条旗帜按名次排布：`1ST` 居中最高（高 200px、宽 86px），`2ND` 左（高 160），`3RD` 右（高 140），`4TH` 最左（高 120）；旗面颜色金黄 / 银蓝 / 铜橙 / 深灰，旗面底部 V 形缺口，名次白字居中。
4. 每只猫的头像从对应旗帜顶端弹出（延迟 80ms 递增）。
5. 无彩带、无皇冠；保留不可跳过。

代码提示词

> 重写 `paintWin`（`effects.ts`）：背景为径向渐变（中心 `#6e1414`，边缘 `#3a0b0b`）+ 24 个确定性虚化圆点（`alpha 0.08 至 0.16`）+ 底部 90px 火焰带（`lowFx` 用两色波浪）。`seg(p, 0, 0.2)` 顶部逐字 `outBack` 绘制 `WINNER`（白色、字号 96、描边 12 `#141210`）。`seg(p, 0.1, 0.7)` 绘制四条旗帜：`1ST` 居中（宽 86、高 200、`#ffc93c`），`2ND` 左侧（高 160、`#9fc4e8`），`3RD` 右侧（高 140、`#d98a4a`），`4TH` 最左（高 120、`#4a4a55`），旗面底部 V 形缺口，名次白字 28px；每只猫头像在对应旗帜顶端延迟 80ms 以 `outBack` 弹出（`scale 0.4 -> 1.0`）。`seg(p, 0.85, 1)` 右下绘制绿色圆角按钮 `BACK TO MAIN MENU`。删除皇冠、彩带与原名条逻辑，保持 `skippable=false`。

生图提示词

> Hand-drawn cartoon card game winner screen: dark red bokeh background with flames along the bottom, huge white "WINNER" title with thick black outline at the top, four vertical podium banners labeled 1ST 2ND 3RD 4TH in gold silver bronze and grey, cute cat avatars inside vintage TVs standing on top of each banner, flat saturated colors, thick ink outlines, celebratory finale, 16:9

---

### 4.16 外围界面（主菜单、模式选择、加载页、倒计时）

实拍分镜（实况 00:00 - 00:16、01:22 - 01:24、16:16 - 16:18；截图 01、02、12）

| 界面 | 画面 |
| --- | --- |
| 主菜单 | 手绘客厅场景（暖黄墙、沙发、盆栽、地毯），黑猫坐在红色坐垫上；左侧竖排卡牌按钮：红色 `PLAY`（带黑猫与卡牌插画）、灰色 `LEARN TO PLAY`、灰色 `SETTINGS`；右侧宣传卡与绿色 `SHOP` 按钮；按钮悬停时爆出彩纸 |
| 模式选择 | 顶部 `SELECT A GAME MODE`；三张倾斜的卡牌按钮：蓝色 `PLAY WITH FRIENDS`、橙色 `PLAY WITH STRANGERS`、绿色 `PLAY WITH ROBOTS`，每张带一只猫插画；黑猫仍在坐垫上 |
| 加载页 | 暗红底 + 火焰 + 黑猫坐姿 + 两行斜排标题 `EXPLODING KITTENS 2`（白字黄描边） |
| 倒计时 | 中央放大自己的电视猫头像，白色数字 `5` 至 `0` 叠在头像上，右下红色 `CANCEL`，右侧轮次信息框 |

改造点（仅表现层）

1. 按钮统一为「卡牌造型」：圆角 14、粗描边 4、底部 4px 深色厚边模拟卡片厚度，悬停上浮 4px 并喷 6 颗彩纸。
2. 所有按钮主色沿用现有 token，不新增色板。
3. 倒计时数字使用标题黄或纯白 + 黑描边 8px，叠在头像上而非独立居中。

代码提示词

> 只修改样式层与 `visual` 层，不触碰状态机：按钮类名统一加 `card-btn`，样式为圆角 14、边框 4px `#141210`、底部阴影 `0 4px 0 #141210`，`:hover` 时 `translateY(-4px)` 并用确定性随机喷出 6 颗彩纸（`prefers-reduced-motion` 下关闭）。倒计时数字使用 `#ffffff` 填充与 8px `#141210` 描边并绝对定位在头像中心。其余文案与布局不改。

---

### 4.17 细节反馈（准星、选牌、淘汰头像、计数令牌）

实拍分镜（实况 03:10、10:42、16:45、16:50；截图 05、09）

| 动作 | 画面 |
| --- | --- |
| 选目标 | 目标头像上叠一枚红白准星：外圈白环 + 红色十字线 + 中心红点，准星轻微呼吸缩放；底部 caption `MATCHING FOR XXX` |
| 选牌 | 手牌被指针抓住后上浮放大（约 1.4 倍）并随指针倾斜，未选中牌保持在扇形原位 |
| 可出牌 | 可交互手牌底边有一条细金线提示，无呼吸发光 |
| 淘汰头像 | 座位头像换成白框黑猫遗像（X 眼、龇牙），左上角玩家条头像同步换成黑猫 X 眼 |
| 计数令牌 | 牌桌左侧沿弧线排列 4 至 6 枚黑色 X 眼猫头令牌，已消耗的变暗，当前激活的描白边（实拍中用途待确认，先按「剩余次数 / 数量计数」实现） |

改造点（仅表现层，不改任何计时或判定）

1. 选牌上浮幅度与放大系数统一为 14px / 1.4（与实拍一致），回落用 `outCubic`。
2. 目标准星用画布或 DOM 覆盖层实现：白环半径 22、红色十字长 34、中心点半径 3，1.2s 呼吸周期。
3. 淘汰头像替换为黑猫遗像资产，切换时 `scale 1.1 -> 1.0`。
4. 计数令牌按弧线排布，每枚直径 26px，已消耗 `alpha 0.35`。

代码提示词

> 只修改手牌、头像与覆盖层样式，不触碰状态机与计时：选中卡牌 `translateY(-14px) scale(1.4)` 并跟随指针 `rotate(±6deg)`，回落 `cubic-bezier(0.33, 1, 0.68, 1)`；目标头像覆盖准星（白环 22px、红十字 34px、中心点 3px、1.2s 呼吸）；淘汰头像切换为黑猫遗像并做 `scale 1.1 -> 1.0`；计数令牌沿弧线排布，每枚 26px，已消耗 `alpha 0.35`。所有动画在 `prefers-reduced-motion` 与 `lowFx` 下停用。

---

## 5. 与现有实现的差距与改造优先级

| 优先级 | 动作 | 现状 | 实拍差距 | 改造文件 |
| --- | --- | --- | --- | --- |
| P0 | 出牌 play | 压暗 + 牌名大字 | 实拍不压暗、无台词大字，只有 caption 与头像黄边 | `effects.ts`（`paintPlay`） |
| P0 | 爆炸淘汰 boom | 闪白 + 震屏 + 印章 + 粒子 | 实拍是五段整屏切换 + 火焰框 + 死猫立绘 + 去饱和 | `bombSequence.ts`（`boom`） |
| P0 | 回合 turn | 深色胶囊横幅 | 实拍是奶油黄斜纹满宽横幅 + 红猫牌角色 + 四级小标签 | `effects.ts`（`paintTurn`） |
| P0 | 胜利 win | 头像 + WINNER + 名条 | 实拍是暗红散景 + 1ST 至 4TH 旗帜领奖台 | `effects.ts`（`paintWin`） |
| P1 | 休想 nope | 印章从右侧飞入 | 实拍是紫粉毛臂砸红卡 + 红色大字，无印章与色散 | `actionSequence.ts`（`nope`） |
| P1 | 抽到炸弹 bomb | 抖动 + 闪白 + 放射线 | 实拍是暗角 + 大卡 + 两行大字 + 头像弹出 | `bombSequence.ts`（`bomb`） |
| P1 | 偷牌 / 组合 combo | 扇形展开飞向目标 | 实拍是大卡悬停翻面 + 甜甜圈贴纸 + 飞入手牌 | `effects.ts`、`paintTransfer` |
| P1 | 抽牌 draw | 弧线 + 拖尾 | 缺牌堆白色光柱与落手白边高亮 | `effects.ts`（`paintDraw`） |
| P2 | 洗牌 shuffle | 交错 + 循环箭头 | 实拍是白色漫画云团，无交错 | `actionSequence.ts`（`shuffle`） |
| P2 | 攻击 attack | 爪痕 + x2 徽章 | 缺 `REDIRECT TURN TO` 收尾标签；爪击本身待补帧 | `actionSequence.ts`（`attack`） |
| P2 | 恩惠 favor | 光束 + 爱心 + 猫头 | 实拍是绿手取牌 + 弧线飞行，无光束爱心 | `actionSequence.ts`（`favor`） |
| P2 | 发牌 deal | 交错飞行 | 缺牌堆泵动、手牌落点回弹、开局仪式 | `effects.ts`（`paintDeal`） |
| P2 | 预见未来 seeFuture | 三张翻牌 | 缺高光扫带与深棕暗角；三张翻牌过程待补帧 | `actionSequence.ts`（`seeFuture`） |
| P2 | 放回 insert | 槽位面板 | 文案改为 caption 风格，补指针、刻度、回弹 | `effects.ts`、`insertion.ts` |
| P3 | 跳过 skip | 扫条 + 猫爪 | 去掉台词文字，改为 caption；演出待补帧 | `actionSequence.ts`（`skip`） |
| P3 | 细节反馈 | 手牌与头像样式 | 选牌放大 1.4、准星、黑猫遗像、计数令牌 | 样式层与覆盖层 |

说明：P0 是观感差距最大的四项，全部与「文案层级」和「整屏状态切换」两条规律有关；P1 是打断类与揭示类动作；P2 是补完类；P3 为细节。

---

## 6. 可直接复用的通用提示词

### 6.1 生图 / 生视频风格系统提示词

> Hand-drawn 2D cartoon party card game UI, flat saturated colors, thick black ink outlines 6-12px, chunky rounded shapes, warm wooden table with cozy props, cream-yellow striped banners, bold yellow headline text with heavy black outline, red comic impact text with white outline, comic explosion clouds, flame frame borders, sepia desaturated aftermath state, vintage TV sets with cats as player avatars, oversized cartoon hands as pointers (white glove for self, green three-finger hand for others, purple furry arm for NOPE), motion study keyframe, 16:9, no photorealism, no 3D render

### 6.2 编码 AI 的改造系统提示词

> 你在改造一个网页卡牌游戏（React + TypeScript + Canvas 2D）的牌桌演出。约束：1）只改表现层（`apps/game-web/src/table/canvas/*`、`src/visual/*` 与样式层），不触碰规则引擎、服务端协议与状态机；2）绘制只读 `AnimMeta` 公开字段与进度 p，隐藏信息场景只画卡背；3）随机效果用确定性种子；4）`lowFx` 减少粒子并关闭模糊与色散，但保留整屏状态切换；5）`flash` 关闭时禁用全屏白闪；6）`bomb`、`boom`、`win` 不可跳过，其余可跳过；7）文案统一走四级组件（全屏横幅 / 中屏大字 / 底部 caption / 头像小标签），不要各分支自写字号；8）沿用现有色板与 `EASE`；9）改完运行 `pnpm --filter @bombcat/game-web test`、`typecheck`、`build`，全绿后单独提交一次 commit。

### 6.3 单动作改造任务模板

> 【动作】<动作名>（`<EffectKind>`）
> 【参考】本文第 4 节对应条目的实拍分镜（见 `./截图/` 对应编号）
> 【文件】<具体文件与函数>
> 【要求】<摘录 2 至 4 条改造点>
> 【验收】`effect-gallery` 中可完整播放；`lowFx` 与 `flash` 两种设置下不报错且信息可读；现有测试全绿；不出现牌面泄露；文案只出现在四级组件规定的位置。

---

## 7. 参考截图索引

| 文件 | 覆盖内容 | 看什么 |
| --- | --- | --- |
| `截图/01-主菜单与模式选择.jpg` | 实况 00:00 - 00:12 | 卡牌造型按钮、悬停彩纸、黑猫坐垫 |
| `截图/02-开局倒计时与发牌.jpg` | 实况 01:20 - 01:27 | 加载页、`GAME STARTING 5..0`、发牌飞行、牌堆落位 |
| `截图/03-开局仪式与先手大字.jpg` | 实况 16:28 - 16:38 | 先手仪式大字、发光电视框大猫、彩带、caption |
| `截图/04-YOUR-TURN横幅与回合标签.jpg` | 实况 10:09 - 10:15 | 奶油黄斜纹横幅、红猫牌角色、`XXX'S TURN` 标签 |
| `截图/05-手牌拖拽与出牌聚焦.jpg` | 实况 05:09 - 05:25 | 绿手拖牌、牌放大跟手、落桌、`PLAYING...` |
| `截图/06-NOPE砸牌与反制.jpg` | 实况 22:18 - 22:21 | 紫粉毛臂、红卡砸桌、`NOPE!` 大字、caption |
| `截图/07-抽到炸弹猫揭示.jpg` | 实况 12:45 - 12:48 | 绿手抓牌、暗角、黑卡大卡、两行大字 |
| `截图/08-爆炸淘汰全流程.jpg` | 实况 12:44 - 12:50 | 星爆、云团、速度线、火焰框、死猫、`EXPLODED!`、淘汰 caption |
| `截图/09-淘汰后状态与放回牌堆.jpg` | 实况 10:42 - 10:54 | 黑猫遗像、放回牌堆提示、caption 切换 |
| `截图/10-洗牌云团与偷牌.jpg` | 实况 06:38 - 06:48 | 白云团、`IS ABOUT TO SHUFFLE!`、绿手偷牌 |
| `截图/11-偷牌翻面与目标选择.jpg` | 实况 19:08 - 19:20 | 大卡悬停翻面、彩虹牌面、飞入手牌 |
| `截图/12-胜利领奖台与主菜单.jpg` | 实况 15:17 - 15:25 | `WINNER`、1ST 至 4TH 旗帜、火焰、返回按钮 |
| `截图/13-官方预告片关键帧A.jpg` | 预告片 0 - 10.5s | 加载页、白色手套指针、大字字幕、大卡展示 |
| `截图/14-官方预告片关键帧B.jpg` | 预告片 10.5 - 20s | `SEE THE FUTURE` 大卡、毛手拍牌、`NOPE!`、带眼睛云团 |

---

## 8. 待补帧清单

以下动作在本次取样中未命中完整过程，建议后续在实况视频中按关键词定位（如 `STEALS`、`SHUFFLE`、`MATCHING`、`EXPLODED`）后补 4 至 5fps 抽帧，再回填第 4 节对应条目：

1. 攻击 `attack` 的爪击 / 拍打演出（目前只核对到 `REDIRECT TURN TO` 标签）。
2. 跳过 `skip` 的完整过程。
3. 预见未来 `seeFuture` 的三张牌翻面过程。
4. 恩惠 `favor` 的取牌与交牌完整过程。
5. 拆除 `defuse` 的剪线 / 吸火演出。
6. 计数令牌弧的语义（剩余次数还是炸弹数量）需结合规则或官方说明确认。
