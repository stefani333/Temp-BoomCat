# Exploding Kittens 2 动作特效提炼与改造提示词库

- 参考视频：https://www.youtube.com/watch?v=G3LPgr3mOrQ （CHAOTIC CAT CARD GAME!! - Exploding Kittens 2 (PC Gameplay)）
- 对标产品：Exploding Kittens 2（Marmalade Game Studio，2024，PC / 移动端）
- 适用对象：`apps/game-web` 牌桌演出（`src/table/canvas/*`、`src/visual/*`）
- 用途：按动作逐条给出演出拆解、改造建议与可直接使用的提示词，供美术生成参考图或由 AI 直接改代码

---

## 0. 来源边界说明

本机网络无法直连 YouTube（TLS 连接被重置），无法下载该视频或逐帧解析画面。本文的动作演出提炼依据如下三类公开信息，并结合了本仓库现有动画实现做差距对照：

1. 视频页面元数据：标题、频道、内容定位（PC 实况演示）。
2. 该视频所演示产品 Exploding Kittens 2 的官方商店页面与官网（Steam 商店页、Marmalade 官网、App Store 文案）中公开的演出卖点与官方截图上出现的提示文字，例如：
   - `NOPE NINJA DELIVERS A WICKED DRAGON KICK.`
   - `DEPLOY THE THOUSAND-YEAR BACK HAIR`（ATTACK 2X）
   - `ENGAGE THE HYPERGOAT`（SKIP）
   - `A PLAGUE OF BAT FARTS DESCENDS FROM THE SKY.`（SHUFFLE）
   - `ASK FOR A BACK HAIR SHAMPOO`（FAVOR）
   - `UPDATE ON THE SPECIAL OPS BUREAU`（SEE THE FUTURE）
   - `DEFUSE VIA ...`（拆弹演出）
   - `YOUR TURN!` 回合大字
   - `SAVE YOURSELF. BURN YOUR ENEMIES.`（爆炸猫）
3. 公开评测与下载站对动画的描述：拆弹为激光笔 / 猫薄荷三明治等道具动画；攻击卡表现为拍打对手屏幕；Nope 为忍者飞踢打断；爆炸猫触发时屏幕震动伴随猫叫；出牌有专属演出与大字文案。

结论：本文提炼的是该作品在视频中呈现的「每个动作的演出公式」，与视频某一秒画面不保证逐帧一致。若需要逐镜头对齐，请将录屏文件或关键帧截图放入工作区，可据实逐帧补录。

---

## 1. 对标产品「好看」的六个原因

1. 每张牌都有一句专属演出台词
   出牌时不是只飞一张牌，而是「卡牌飞入居中 -> 放大定格 -> 专属大字文案砸下 -> 效果发生」。台词的荒诞感本身承担了幽默与记忆点，是 UI 观感差距最大的来源。
2. 全屏聚焦的舞台语言
   动作发生时整块牌桌压暗并轻微去饱和，焦点区域有径向光晕，玩家视线被强制拉到卡牌上；动作结束后焦点平滑退回牌桌。
3. 三段节拍：预备 -> 爆发 -> 余韵
   先有「预备」帧（蓄力、悬停、收拢），再有 2 至 4 帧的「爆发」（缩放、冲击环、闪白、震屏），最后是「余韵」（元素飘散、文案停留、缓动回位）。多数动画不好看是因为只有中间一段。
4. 夸张缓动
   大量使用带过冲的 `outBack`、`outExpo`，配合轻微旋转与弹性回弹，避免匀速与线性缩放造成的塑料感。
5. 漫画化视觉语言
   粗描边（6 至 12px）、速度线、冲击环、放射线、斜切印章、色散错位、星形粒子。所有效果都是高饱和、纯色、少渐变的扁平冲击。
6. 声音与画面共用一条时间轴
   每个动作都有明确的落点音（impact cue），如 `attack` 0.4 拍击、`shuffle` 0.76 洗牌、`bomb` 0.27 爆炸，画面与音效严格对齐。

---

## 2. 全局改造基线

### 2.1 色彩角色（沿用现有 token，不新增主题色）

| 语义 | 主色 | 辅色 | 使用动作 |
| --- | --- | --- | --- |
| 主强调 / 标题 | `#ffdc59` gold | `#fff3da` white | 通用、胜利、拆除成功 |
| 攻击 / 危险 | `#fc416a` | `#c21f3f` | 攻击、休想一层、淘汰印章 |
| 跳过 / 速度 | `#5ef2ff` | `#06202b` | 跳过、冷却 |
| 洞见 / 神秘 | `#dba8ff` | `#673ca7` | 预见未来、卡背 |
| 安全 / 解除 | `#79ffdb` | `#0eb999` | 拆除 |
| 求助 / 温度 | `#ffb347` | `#ff7ea9` | 恩惠、交牌 |
| 爆炸 | `#ffb347` -> `#fff6cf` | `#ff5a3c` | 抽到炸弹、爆炸淘汰 |
| 中性面板 | `#10253a` | `#ceaa70` | 面板、提示条 |

### 2.2 缓动与节拍

| 用途 | 缓动 | 说明 |
| --- | --- | --- |
| 入场 / 飞出 | `EASE.outCubic` | 快起慢停 |
| 文案 / 徽章弹入 | `EASE.outBack` | 过冲回弹，是「好玩」的核心 |
| 吸收 / 收拢 | `EASE.inCubic` | 慢起快收，用于蓄力和吸回 |
| 飞行 / 切换 | `EASE.inOutCubic` | 弧线运动 |
| 余韵 | `linear` 配正弦 | 呼吸、漂浮 |

通用三段节拍模板（按进度 p 划分）：

```
0.00 - 0.20  预备：压暗、聚焦、卡牌飞入或蓄力
0.20 - 0.45  爆发：定格放大、冲击环、闪白、震屏
0.45 - 1.00  余韵：文案停留、粒子飘散、缓动退场
```

### 2.3 大字排版规范

- 字体：优先使用现有界面字体的重字重，纯色填充 + 8 至 10px 深色外描边 + 轻微投影。
- 变换：入场 `scale 0.6 -> 1.05 -> 1.0`（`outBack`），随机 -3 至 +3 度微旋转，退场向上位移 14px 并淡出。
- 位置：动作主体下方 80 至 120px，或底部居中安全区，不遮挡手牌与牌堆。
- 长度：中文不超过 10 个字，英文不超过 22 个字符。
- 逐字入场：每个字符延迟 40 至 60ms，逐字 `outBack` 缩放，用于 WINNER、YOUR TURN、卡片专属台词。

### 2.4 建议时长（与现有 `DUR` 对照）

| 动作 | 现有 `DUR` | 建议目标 | 说明 |
| --- | ---: | ---: | --- |
| deal | 尾延迟 + 320 | 保持 | 连续发牌，单张 320ms |
| draw | 560 | 560 至 680 | 普通抽牌保持快节奏 |
| play / 出牌台词 | 1500 | 1200 至 1400 | 聚焦 + 台词 + 退场，需可点击跳过 |
| attack | 1160 | 1100 至 1300 | 含爪击 + 2X 徽章 |
| skip | 1160 | 1000 至 1150 | 含扫过条 + 拜拜 |
| shuffle | 1160 | 1200 至 1350 | 含模拟洗牌动作 |
| seeFuture | 1200 | 1500 至 1700 | 三张牌逐张翻面，留足识读时间 |
| favor | 1160 | 1000 至 1150 | 光束 + 爱心 |
| give | 860 | 860 至 1000 | 弧线飞行 + 落地冲击 |
| nope | 1100 | 1000 至 1150 | 印章砸下 + 横向撕裂纹 |
| bomb | 1580 | 1600 至 1800 | 关键演出，含屏息段 |
| defuse | 1780 | 1600 至 1800 | 关键演出，含引线 + 吸火回卷 |
| insert | 1450 | 1450 | 插牌预览独立画面 |
| boom | 1700 | 1700 至 1900 | 关键演出，含头像炸飞与淘汰印章 |
| turn | 900 | 700 至 900 | 回合横幅，自方回合加重 |
| combo | 1160 | 1200 至 1400 | N 张同牌展开 + 集中冲击 |
| win | 950 | 1200 至 1500 | 胜者入场 + 逐字 WINNER |

### 2.5 硬约束（改代码时必须保持）

1. 只读取 `AnimMeta` 的公开字段，不读取引擎状态；隐藏信息（预见未来、偷牌、交牌）只能画卡背。
2. 不改变任何游戏规则与判定；动画只负责表现。
3. `lowFx` 下减少粒子数量、关闭阴影模糊与色散，保留动作可读性。
4. `flash` 关闭时禁用全屏白闪，改用闪色边框或局部爆发替代。
5. `boom`、`bomb` 等关键演出不可被点击跳过，其他可跳过。
6. 所有随机数使用确定性种子，保证同一帧序列可复现。

---

## 3. 动作特效逐条提炼

每条格式：参考演出（分阶段） -> 本仓库现状 -> 改造点 -> 代码提示词 -> 生图提示词。

---

### 3.1 发牌 deal

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 预备 | 0 至 20% | 牌堆亮起，第一张牌弹起 |
| 连续发放 | 每张间隔约 70ms | 卡牌从牌堆沿弧线飞向各座位，自身旋转 + 轻微缩放 |
| 落点 | 单张约 320ms | 到自己手牌位时正面翻开，到对手座位时以卡背落位 |

本仓库现状：`paintDeal` 已实现交错飞行（`i * 70ms`、320ms 单张），有 3 个金色拖尾方块，牌堆起点弹跳弱。

改造点
1. 牌堆在发牌期间持续「泵动」：每发一张 `pile.scale 1.0 -> 1.06 -> 1.0`，并喷出 2 至 3 颗金色小方粒。
2. 对手落点补一圈约 20px 的金色落点环（`outCubic` 扩散 + 淡出）。
3. 自己手牌位落牌时增加 6px 的上弹回位（`outBack`），让「接牌」有手感。
4. 发牌结束增加一次全桌扫光（从左到右 `alpha 0.12` 的斜向光带，约 260ms）。

代码提示词

> 修改 `apps/game-web/src/table/canvas/effects.ts` 的 `paintDeal` 与 `flight`：保持现有的交错 70ms 与 320ms 单张节奏。新增牌堆泵动（每张起发时 `scale` 用 `outBack` 弹到 1.06 再回 1.0），在牌堆位置每张喷 3 颗金色方粒（确定性种子，`lowFx` 减为 1 颗）；对手落点补 `drawShockwave` 落点环（半径 8 到 26，`alpha` 0.7 到 0）；自己手牌位落点后 6px 上弹回位。重新加载后截图对比，不改动 `renderer.ts` 与任何游戏状态字段。

生图提示词

> Stylized cartoon card game table UI, dealing animation keyframe, cards flying in arcs from a glowing deck to player seats, golden motion trails, small spark particles, bold dark outline, flat saturated colors, playful party game aesthetic, dark teal felt table, centered composition, game UI motion study sheet --ar 16:9

---

### 3.2 抽牌 draw

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 抓起 | 0 至 20% | 牌堆顶牌被「吸」起，伴随小尘团 |
| 飞行 | 20% 至 75% | 卡牌面向持有者大幅弧线飞出，带 2 至 3 段残影 |
| 落手 | 75% 至 100% | 落入手牌时轻微放大回弹，自己抽牌时翻面展示 |

本仓库现状：`paintDraw` -> `flight`，卡背飞行到 50% 后翻正面，拖尾最多 3 颗，落点只做 6% 缩放脉冲。

改造点
1. 飞行初段加「蓄力收缩」：卡牌先 0.85 倍后弹到 1.15 倍飞出。
2. 飞行弧线高度从 84 提到约 110，并让整张牌旋转 12 度回正。
3. 落手瞬间在手牌位产生一次小冲击环 + 3 颗金色星点，配合手牌区整体下压 4px 再回弹。
4. 抽牌本身不加专属大字，避免与出牌竞争视觉。

代码提示词

> 修改 `paintDraw` 与 `flight`（`effects.ts`）：飞行时间轴改为「0 至 12% 收缩到 0.85 倍 -> 12% 至 30% `outBack` 弹到 1.15 倍并起飞」。弧线高度提到 110，旋转角从 `0.28 * sin` 改为「初始 -0.12 回正到 0」。落点增加 `drawShockwave`（半径 10 到 30）与 3 颗金色星点（`lowFx` 关闭星点）。仅在自己为抽牌者且卡面可见时保留翻面逻辑，其他情况继续画卡背。

生图提示词

> Stylized cartoon card game UI, drawing a card animation keyframe, a single card arcing from the deck toward the player hand with golden trail and slight tilt, dark vignette focus, bold outlines, flat vibrant colors, playful party game, clean game UI motion study --ar 16:9

---

### 3.3 通用出牌 play（出牌聚焦 + 专属台词）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 入场 | 0 至 20% | 牌桌压暗约 35%，牌从出牌者座位沿弧线飞入舞台中央并放大到约 180px |
| 定格 | 20% 至 62% | 卡牌有节奏地「呼吸」缩放（两次心跳），背后出现金色光晕与旋转光点 |
| 台词 | 40% 至 90% | 卡牌下方砸下该牌专属的荒诞台词大字，逐字或整体 `outBack` 入场 |
| 退场 | 78% 至 100% | 卡牌缩小飞向弃牌堆，压暗层淡出 |

本仓库现状：`paintPlay` 已有压暗、幽灵残影、心跳、金色阴影与标题文字，但标题只显示牌名（如「攻击」），没有专属台词；聚焦背景只是纯色压暗，没有光晕与推镜。

改造点
1. 新增「台词」数据层：`cardLines.ts` 按卡牌 key 返回一句中文台词与一句英文台词（中英两版，示例见 3.4 至 3.9 各条），缺省用牌名。
2. 入场时镜头轻微推近 1.0 -> 1.08（对中央区域整体缩放），退场回 1.0。
3. 舞台中央加径向金色光晕与 8 颗环绕缓动光点，退场时同步淡出。
4. 台词取代现状的牌名文字：字号 34 至 38、金色描边 9、整体 `outBack` + 逐字两段式，停留不少于 300ms。
5. 组合牌（`comboCount > 1`）走 3.15 的独立分支，不进此分支。

代码提示词

> 修改 `paintPlay`（`effects.ts`）并新增 `apps/game-web/src/table/canvas/cardLines.ts`。`cardLines.ts` 只导出 `lineFor(key: string): { zh: string; en: string } | null`，不引用任何引擎类型。`paintPlay` 在入场时对中央区域做 `EASE.outCubic` 的 1.0 到 1.08 缩放（作用于光晕、卡牌与台词），舞台中央加一层径向金色光晕（半径 220，`alpha` 0.22）和 8 颗环绕光点；台词优先级为 `lineFor(meta.cards[0].key).zh`、`meta.params.labels[0]`、`titledCard(meta).label`。退场时台词与光晕一起淡出。`lowFx` 下减少光点数量并关闭阴影模糊。隐藏信息场景继续只画卡背与卡牌名，不显示台词。

生图提示词

> Cartoon card game UI, a card spotlight reveal moment, single card enlarged in the center with golden halo and orbiting sparkles, dark teal table dimmed in background, bold chunky flavor text banner below the card, thick outlines, flat saturated retro party-game style, dramatic but goofy --ar 16:9

---

### 3.4 攻击 attack

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 预备 | 0 至 18% | 出牌者方向出现红色三角指向箭头，目标头像微微上浮 |
| 爪击 | 10% 至 50% | 三道红色猫爪抓痕自出牌者方向飞向目标，末端带白色高光芯 |
| 命中 | 42% 至 62% | 目标位置爆发红色冲击环与四角金色火花，目标头像短促左右震动 3 次 |
| 标记 | 44% 至 90% | 目标上方弹出红底金边 `×2` 徽章（`outBack`），下方两颗红点在 50ms 间隔内依次弹入 |
| 退场 | 82% 至 100% | 徽章缩小淡出，屏幕整体回弹一次 |

参考台词：`DEPLOY THE THOUSAND-YEAR BACK HAIR`，中文化可写「释放千年背毛」「吃我一记猫爪连击」。

本仓库现状：`paintAction` 的 `attack` 分支已有红箭头、三道爪痕、命中环、金色火花与 `×2` 徽章，完成度最高；问题在命中时目标头像不震动、无屏幕回弹、无台词、叠层攻击（连续攻击回合累加）没有视觉区分。

改造点
1. 命中瞬间让目标头像位置做 3 次衰减水平抖动（幅度 6px、周期约 90ms）。
2. 命中时全屏轻微回弹：整块舞台 `scale 1.0 -> 1.015 -> 1.0`（约 140ms）。
3. 增加专属台词「释放千年背毛」，位置在 `×2` 徽章下方 40px，红底白字或金字描边。
4. 连续攻击叠层：`params` 已有 `comboCount` 之外可在 `labels` 中传入叠层数时，`×2` 徽章改为 `×N` 并把爪痕数量按层数加色（二层偏橙、三层偏金）。
5. 爪痕出现时加短促的白色速度线残影（2 条，紧跟爪痕尾部）。

代码提示词

> 修改 `paintAction` 的 `attack` 分支（`actionSequence.ts`）：命中窗口 `seg(p, 0.42, 0.62)` 内让目标头像做 3 次衰减水平抖动（幅度 6px × `(1-hit)`，`sin(hit * 3π)`），全屏 `scale 1.0 + 0.015 * sin(hit * π)`；徽章文字支持 `×N`（`N = max(2, comboCount)`），并在徽章下方 40px 渲染台词「释放千年背毛」（金色描边 8，`seg(p, 0.44, 0.58)` 弹入，`seg(p, 0.82, 0.96)` 淡出）。爪痕尾端各加 2 条 6px 白色残影线（`lowFx` 关闭）。保持 `CUES.attack` 的 0.4 拍击音不变。

生图提示词

> Cartoon card game attack effect keyframe, three bold red cat claw slashes flying from caster toward target avatar, hit burst ring and golden sparks, red badge "x2" with gold border bouncing over the target, thick dark outlines, speed lines, flat saturated colors, playful chaotic party game UI, dark table --ar 16:9

---

### 3.5 跳过 skip

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 挥爪 | 0 至 30% | 画面右下角一只卡通猫爪左右摇摆，旁边轻飘「拜拜」小字 |
| 扫条 | 10% 至 45% | 一条青色能量横条扫过被跳过者的头像，条内显示 `SKIP` |
| 脉冲 | 45% 至 72% | 目标头像外圈青色脉冲扩散，头像整体轻微下沉 3px |
| 停顿 | 72% 至 100% | 横条淡出，猫爪收回 |

参考台词：`ENGAGE THE HYPERGOAT`，中文化可写「发动超级山羊」「这回合免了」。

本仓库现状：`skip` 分支已有挥爪 + 「拜拜～」+ 青色扫条 + 脉冲；缺台词、缺目标头像下沉与震动、扫条没有斜切速度感。

改造点
1. 扫条改为右倾 12 度的斜切条，前后各加一条细白线残影，扫过速度加快（0.1 至 0.4）。
2. 目标头像在扫条经过时下沉 3px 并在 0.45 后回弹。
3. 扫条内部 `SKIP` 文字加 2px 深色描边与横向拉长（`scaleX 1.15`）。
4. 增加台词「这回合免了」，位置在被跳过者头像下方 56px，青色描边。
5. 猫爪挥动时增加 2 条弧形运动线，强化「挥手」动作。

代码提示词

> 修改 `paintAction` 的 `skip` 分支（`actionSequence.ts`）：扫条窗口改为 `seg(p, 0.1, 0.4)`，绘制时 `rotate(12deg)` 斜切，前后各画一条 2px 白色残影线；扫条经过时目标头像 `translateY(3px * sin(sw * π))` 并在 `seg(p, 0.42, 0.62)` 用 `outBack` 回位。`SKIP` 文字加 2px 深色描边并 `scale(1.15, 1)`。被跳过者头像下方 56px 渲染台词「这回合免了」（青色 `#5ef2ff`，描边 8，`seg(p, 0.38, 0.52)` 弹入，`seg(p, 0.8, 0.95)` 淡出）。猫爪左右两侧加 2 条弧形运动线（`lowFx` 关闭）。

生图提示词

> Cartoon card game skip effect keyframe, a cyan diagonal energy bar sweeping across a player avatar with "SKIP" text, cute cartoon cat paw waving with "bye bye" motion lines, thick outlines, flat vibrant cyan accent on dark table, goofy party game UI, motion study --ar 16:9

---

### 3.6 洗牌 shuffle

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 聚拢 | 0 至 15% | 两叠卡背从左右聚到中央 |
| 模拟洗牌 | 15% 至 70% | 两叠牌上下交错抖动 3 至 4 个来回，带残影与旋转，中央有乱流粒子 |
| 合拢 | 70% 至 86% | 两叠合成一叠并整体弹一下 |
| 旋转标记 | 84% 至 100% | 牌堆上方出现旋转的金色循环箭头，最后一道扫光掠过 |

参考台词：`A PLAGUE OF BAT FARTS DESCENDS FROM THE SKY.`，中文化可写「蝙蝠屁风暴降临」。

本仓库现状：`shuffle` 分支有合拢、交错、合拢弹跳与旋转循环箭头，已接近对标；缺台词、缺乱流粒子、交错阶段节奏略僵硬。

改造点
1. 交错阶段每次换位加 `outBack` 的 6% 过冲，帧间用残影保留上一位置的淡影（2 帧）。
2. 中央生成 8 至 12 颗金色/紫色小方粒随机向上飘散（确定性种子）。
3. 旋转循环箭头出现时牌堆下方 70px 渲染台词「蝙蝠屁风暴降临」，逐字入场 40ms。
4. 合拢瞬间牌堆底座压扁 4% 再弹回。

代码提示词

> 修改 `paintAction` 的 `shuffle` 分支（`actionSequence.ts`）：交错摆动增加 `outBack` 过冲与 2 帧淡残影；在中央 `(530, 205)` 用确定性种子生成 8 颗（`lowFx` 2 颗）金紫小方粒向上飘散（`alpha` 随 p 衰减）。`seg(p, 0.84, 1)` 时在牌堆下方 `y + 70` 逐字渲染台词「蝙蝠屁风暴降临」（金色，描边 8，每字延迟 40ms，`outBack`）。合拢时牌堆 `scale(1.04, 0.96)` 一帧后回正。保持 `CUES.shuffle` 的 0.76 洗牌音不变。

生图提示词

> Cartoon card game shuffle animation keyframe, two stacks of purple card backs riffle-interleaving with motion trails and floating sparkle particles, golden circular shuffle arrows above the deck, bold outlines, flat playful party game UI, dark teal table, energetic composition --ar 16:9

---

### 3.7 预见未来 seeFuture

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 开场 | 0 至 15% | 全屏压暗至约 62%，紫色雾光从中央散开 |
| 发牌 | 8% 至 36% | 三张牌自中央依次飞向三个卡位（中、左、右略高），错开 75ms |
| 翻面 | 36% 至 52% | 三张牌依次由卡背翻成正面，翻面是水平缩放穿过 0 的 3D 翻转 |
| 静止 | 52% 至 85% | 牌面保持展示，卡位外圈紫色圆环扩散一次，上方飘起星点 |
| 收起 | 86% 至 100% | 三张牌向中央收拢缩小，压暗淡出 |

本仓库现状：`seeFuture` 分支已具备上述全部环节，并带「仅你可见」徽章；主要问题是三张牌的翻面是纯水平缩放（无背面厚度感），没有从卡背到正面的高光扫过，台词缺失。

改造点
1. 翻面时给卡牌加一条高光扫带（宽度约 26px，随 `flip` 从左到右移动），强化翻牌质感。
2. 每张牌翻正后下方 12px 出现该牌名小标（14px，紫色），停留至收起。
3. 顶部渲染台词「窥探命运三张牌」，紫色描边，逐字入场。
4. 三张牌全部翻完后，中央牌位外圈扩散一圈较大的紫色冲击环。
5. 非自己视角（`cards` 为空）只显示紫色卡背，不加载任何牌面 sprite，保持现有防泄密逻辑。

代码提示词

> 修改 `paintAction` 的 `seeFuture` 分支（`actionSequence.ts`）：在 `back`（翻面）窗口内给当前牌面加一条随 `flip` 移动的高光扫带（宽 26px、`alpha` 0.35、`lowFx` 关闭），翻正后在牌下方 12px 显示牌名小标（14px、`#dba8ff`）。`seg(p, 0.08, 0.24)` 起在顶部逐字渲染台词「窥探命运三张牌」。三张牌全部翻完后在中央牌位补一圈紫色冲击环（半径 60 到 150，`alpha` 0.6 到 0）。`meta.cards` 为空时保持仅画卡背。

生图提示词

> Cartoon card game "see the future" reveal screen, three cards floating in a row in purple mystic spotlight, flipping from card backs to faces with glow and sparkles, "only you can see this" badge, dark vignette, thick outlines, flat saturated party game UI --ar 16:9

---

### 3.8 恩惠 favor

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 光束 | 0 至 25% | 一条金橙色曲线光束从出牌者射向目标，光束边缘有细密光点流动 |
| 角色 | 20% 至 80% | 画面下方探出一只卡通猫头（左右微摆），两侧猫爪张开求助 |
| 爱心 | 25% 至 70% | 目标位置向外炸开一圈粉色爱心 |
| 停顿 | 70% 至 100% | 光束淡出，猫爪收回 |

参考台词：`ASK FOR A BACK HAIR SHAMPOO`，中文化可写「给我交出一张牌吧」。

本仓库现状：`favor` 分支已有光束、流动光点、12 颗爱心、猫头与双爪；缺台词、猫头没有表情反馈、爱心数量偏多且是字符。

改造点
1. 光束起点加一次小范围橙色闪光（展示「发出请求」）。
2. 爱心改为桃心路径绘制（或保留字符但减少到 8 颗，按 `lowFx` 减半），并保证颜色在 `#ff7ea9` 与 `#ffb347` 间交替。
3. 猫头在 0.45 至 0.8 区间做轻微点头 2 次。
4. 目标下方 60px 渲染台词「给我交出一张牌吧」，橙色描边。
5. 注意 0.4 秒后把台词与爱心层次放在闹场猫头之后，避免遮挡。

代码提示词

> 修改 `paintAction` 的 `favor` 分支（`actionSequence.ts`）：光束起点 `(530, 438)` 在 `seg(p, 0, 0.12)` 画一次橙色闪光（半径 10 到 40）；爱心数量改为 8 颗（`lowFx` 4 颗），颜色按 `i % 2` 在 `#ff7ea9` 与 `#ffb347` 间交替；猫头在 `seg(p, 0.45, 0.8)` 内叠加 2 次点头（`y` 位移 4px）。目标头像下方 60px 渲染台词「给我交出一张牌吧」（橙色 `#ffb347`，描边 8，`seg(p, 0.3, 0.45)` 弹入，`seg(p, 0.82, 0.95)` 淡出），台词绘制顺序放到猫头之后。

生图提示词

> Cartoon card game favor effect keyframe, golden request beam flying from caster to target, cute cat head peeking from bottom with paws up, pink and orange hearts bursting at target, thick outlines, flat warm saturated palette, playful party game UI on dark table --ar 16:9

---

### 3.9 交牌 give / 取回 recover

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 弧线飞行 | 0 至 90% | 卡牌沿贝塞尔弧线从交牌者飞向收牌者，带 3 个递减金色圆点拖尾，弧顶旋转 |
| 落地 | 76% 至 100% | 落点扩散金色冲击环，接收方头像轻微弹跳 |
| 秘密收牌 | 特殊 | 当交牌双方都不应看到牌面时，全程使用卡背 |

本仓库现状：`paintTransfer` 已实现弧线、拖尾、落地冲击环；缺少收牌者头像弹跳、缺少「取回三条（recover）」时的文案层次与小图标。

改造点
1. 落地冲击环加 4 颗金色角星（`lowFx` 2 颗）。
2. 接收方头像在 0.76 至 1.0 区间上弹 5px（`outBack`）。
3. 飞行过程中卡牌下方全程弱显示所属牌名的小字（12px、半透明），避免只看到牌飞不知道是什么（交牌/偷牌这类隐藏场景不显示）。
4. `recover` 分支顶部标签「取回牌」配一枚小号回收箭头图标，文案停留到 75%。

代码提示词

> 修改 `paintTransfer`（`effects.ts`）：`land` 窗口内在落点补 4 颗（`lowFx` 2 颗）金色角星；接收方头像 `layout` 对应座位在 `seg(p, 0.76, 1)` 用 `outBack` 上移 5px 后回位。`meta.effect === 'give'` 且 `meta.cards[0]?.visibility === 'self'` 时，在飞行卡下方显示牌名小字（12px、`alpha` 0.55）。`recover` 分支顶部文字改为「取回牌」并在左侧加 12px 回收箭头。保持现有隐藏信息逻辑不显示牌面。

生图提示词

> Cartoon card game card transfer keyframe, one card flying along a golden arc with dot trail from one player to another, landing shock ring and gold stars at the receiver, thick outlines, flat saturated party game UI, dark table background --ar 16:9

---

### 3.10 休想 nope（含连锁反制）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 被取消的牌 | 5% 至 90% | 底下被取消的牌变灰，随后一道红色斜线划过 |
| 砸入 | 0 至 22% | 反制印章从反制者座位方向或画面右侧以 `inCubic` 加速砸向中央，由 1.7 倍缩到 1.0，带 3 帧残影 |
| 命中 | 22% 至 50% | 全屏冲击环（红色），印章位置高频抖动（7px），屏幕整体横向撕裂 2 帧 |
| 连锁 | 深度 > 1 | 二层起加色散错位（红蓝分离 2 到 6px），颜色按深度切换：一层红、二层紫、三层橙 |
| 退场 | 62% 至 90% | 被取消的牌缩小淡出，印章停留后淡出 |

参考台词：`NOPE NINJA DELIVERS A WICKED DRAGON KICK.`，中文化可写「休想！忍者飞踢」。

本仓库现状：`nope` 分支已具备灰牌、斜线、冲击环、印章砸入、残影、抖动、色散（深度 > 1）。主要差距：印章固定从右侧 (900, 120) 飞入，而不是从反制者方向；缺台词；缺屏幕横向撕裂。

改造点
1. 印章起点改为反制者座位方向（`meta.sourcePlayerId` 可解时用其座位坐标，否则回退到右侧）。注意当前公开视图下 `sourcePlayerId` 可能为空，需要保持回退。
2. 命中瞬间全屏水平位移 2 帧（±10px 衰减），模拟「画面被撕了一下」。
3. 连锁层次加深时，背景压暗从 0 提到 0.35，并让画面整体放大 3%（`lowFx` 关闭）。
4. 印章下方 64px 渲染台词：一层「休想！」、二层「我偏要休想！」、三层「休想你的休想！」，按深度对应颜色。
5. 动词分词：印章内文字保持「休 想」。

代码提示词

> 修改 `paintAction` 的 `nope` 分支（`actionSequence.ts`）：印章起点改为 `env.seatOf(meta.sourcePlayerId)` 方向（为空时回退 `(900, 120)`），其余砸入、残影、抖动保持。命中窗口 `seg(p, 0.22, 0.42)` 内对整块舞台加水平撕裂偏移（`±10px * (1 - seg(p, 0.22, 0.34)) * sin(p * 260)`，`lowFx` 关闭）。`depth > 1` 时在 `inT` 完成后加大盘压暗到 0.35 并整体 `scale 1.03`。印章下方 64px 按深度渲染台词：1「休想！」、2「我偏要休想！」、3「休想你的休想！」，颜色 `['#ff3045','#a855f7','#ff9f0a'][depth-1]`。

生图提示词

> Cartoon card game "NOPE" counter keyframe, bold red stamp with Chinese characters slamming down over a greyed-out cancelled card, red slash across the card, shockwave ring, chromatic aberration on the text, motion trail, thick outlines, flat saturated party game UI, dark table --ar 16:9

---

### 3.11 抽到炸弹 bomb（关键演出，不可跳过）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 抽出 | 0 至 20% | 炸弹牌从牌堆飞出到中央，带红色外发光 |
| 屏息 | 17% 至 25% | 深红暗角收拢，卡牌放大并高频小幅抖动，抖动幅度随时间递增 |
| 闪白 | 25% 至 32% | 全屏白闪约 110ms（`flash` 关闭时改用白边框脉冲） |
| 爆炸 | 32% 至 100% | 金色放射线旋转爆发 + 冲击环 + 炸弹卡放大回弹 + 震屏衰减 |
| 标题 | 36% 至 98% | 「炸弹来袭！」大字砸下 |

本仓库现状：`paintBombSequence` 的 `bomb` 分支已完整实现抽出、暗角、抖动、闪白、放射线、冲击环、炸弹回弹与标题；节拍与对标接近。差距在于缺乏屏息段的「倒计时/心跳」强化与爆炸瞬间的卡牌碎片四散。

改造点
1. 屏息段增加屏幕整体轻微内缩（暗角同时向内收 4%），以及 2 次心跳式亮度脉冲（暗角 `alpha` 0.35 到 0.6 到 0.35 两轮）。
2. 爆炸瞬间生成 6 至 8 片卡牌碎片（白边矩形）从中心向四周飞散并旋转（`lowFx` 关闭）。
3. 标题增加 3 度斜切与逐字弹入。
4. 暗角中心加一颗呼吸的红点，强化「引信在烧」。

代码提示词

> 修改 `paintBombSequence` 的 `bomb` 分支（`bombSequence.ts`）：屏息段 `seg(p, 0.05, 0.25)` 内让暗角半径按 `1 - 0.04 * sin(π * t)` 内收，并以 `0.5 + 0.5 * sin(t * 4π)` 调制暗角 `alpha`（0.35 到 0.6 两轮心跳）；中央添加半径 6 的呼吸红点。爆炸段 `p >= 0.32` 时用确定性种子生成 8 片（`lowFx` 关闭）白边矩形碎片向外飞散（速度 240 到 520、重力 420、旋转 4 到 9 rad/s、`alpha` 线性衰减）。标题「炸弹来袭！」改逐字 `outBack` 弹入并整体 `rotate(-3deg)`。

生图提示词

> Cartoon card game exploding kitten reveal keyframe, a bomb card enlarged in the center with red glow and jitter, dark red vignette closing in, golden radial burst lines and shock ring, bold text "BOMB INCOMING", thick outlines, flat saturated palette, dramatic chaotic party game UI --ar 16:9

---

### 3.12 拆除 defuse（关键演出，不可跳过）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 剪线 | 0 至 44% | 剪刀从下向上切入，两道引线向两侧弹开，红橙色警示光；仪表盘指针摆动 |
| 吸火 | 44% 至 86% | 画面色调由红转薄荷绿，火焰被吸入卡牌，扫描线自上而下扫过牌面，扩散冲击环与放射火花 |
| 成功 | 68% 至 100% | 中央弹入 `DEFUSED!` 与底部「拆除成功！」 |

本仓库现状：`defuse` 分支已实现上述全部（仪表盘、引线剪断、剪刀、射线收拢、扫描线、冲击环、火花、DEFUSED 文字、底部文案），完成度最高。差距在于转色瞬间缺少一次全屏闪色、仪表指针没有回摆细节。

改造点
1. `t` 过 0.44 的瞬间加一次薄荷绿全屏闪色（`alpha` 0.18，约 100ms），替代白闪更贴合「解除」语义。
2. 仪表指针在前后两段做 `outBack` 回摆（前段偏红区、后段回到绿区）。
3. 底部文案「拆除成功！」保持，上方 `DEFUSED!` 外增加一圈金色描边光晕。
4. 剪刀剪断的两根引线断口补 4 颗橙色火花点。

代码提示词

> 修改 `paintBombSequence` 的 `defuse` 分支（`bombSequence.ts`）：在 `t` 刚越过 0 的位置（`t = clamp01((p - 0.44) / 0.42)`，即 `p ≈ 0.44`）叠加 100ms 薄荷绿 `#79ffdb` 全屏闪色（`alpha` 0.18，`flash` 关闭时改为画面边框脉冲）。仪表指针角度改为按 `t` 做 `outBack`：前段 `+0.5 rad`、后段回到 `-0.2 rad`。`DEFUSED!` 文字叠加 `shadowColor #ffdc59, shadowBlur 18`（`lowFx` 关闭）。剪断处 `(530 ± 245, 233 ± 74)` 生成 4 颗橙色火花点。

生图提示词

> Cartoon card game defuse keyframe, oversized scissors cutting a fuse on a bomb card, fuse halves snapping apart with orange sparks, color shifting from warning red to mint green, scanning line over the card face, shock ring and sparkles, bold "DEFUSED!" text, thick outlines, flat party game UI --ar 16:9

---

### 3.13 放回 insert（插牌预览）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 全景 | 全程 | 独立暗色面板，左侧是横向展开的牌堆槽位（N 个卡背），右侧是当前第几张的计数与提示 |
| 选择 | 交互 | 指针/高亮在槽位间移动，目标槽位放大并出现金色指示箭头 |
| 放入 | 80% 至 100% | 牌滑入槽位，槽位合拢，文案切为「已放回牌堆」 |

本仓库现状：`paintInsert` 调用 `insertion(ctx, atlas, n, index, p)` 完整实现，顶部文字「从牌顶数第 X 张」，底部「正在放回… / 已放回牌堆」。基本满足；可增强：插入瞬间槽位两侧弹出 2 条白色速度线，以及槽位序号刻度。

改造点
1. 选中槽位上方显示金色倒三角指针，随进度上下轻浮。
2. 槽位下方加 1 到 N 的小刻度数字（10px，半透明），让「第几张」更直观。
3. 插入成功时槽位整体做一次 4% 宽度压缩回弹，并给新插入的牌加金色描边脉冲 2 次。

代码提示词

> 修改 `paintInsert`（`effects.ts`）与其调用的 `insertion.ts`：选中槽位上方绘制金色倒三角指针（`y` 偏移 3px 正弦轻浮）；槽位下方绘制 1 到 N 的刻度数字（10px、`alpha` 0.55）；`p` 超过 0.8 后对槽位整体做 `scaleX(0.96) -> 1` 的 `outBack` 回弹，并对新插入卡牌描边做 2 次金色脉冲。不改变 `insertion` 的现有槽位几何与文案。

生图提示词

> Cartoon card game insert-screen UI, horizontal row of card backs as insertion slots, one highlighted slot with golden arrow pointer, small numbered ticks below each slot, dark panel with gold trim, flat playful party game style, thick outlines --ar 16:9

---

### 3.14 爆炸淘汰 boom（关键演出，不可跳过）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 闪白 + 震屏 | 0 至 36% | 开场白闪，随后强震屏衰减；中央火核由白到橙到红向外爆开 |
| 飞溅 | 8% 至 60% | 48 颗粒子（火花 / 猫毛 / 卡牌碎片）抛物线飞散并重力下落 |
| 手牌散落 | 10% 至 62% | 被淘汰者的手牌从座位呈抛物线翻滚飞向弃牌堆 |
| 印章 | 45% 至 100% | 倾斜的 `ELIMINATED` 红色印章由 1.6 倍砸到 1.0，停留后淡出 |
| 标题 | 30% 至 100% | 「轰！被淘汰了」 |

本仓库现状：`boom` 分支已有闪白、震屏、火核、48 粒子、手牌散落、印章与标题。与对标差距：被淘汰者头像本身没有「被炸飞 / 变灰 / 离线」的明确过程，观众需要自己在座位边找答案；缺少震屏时整桌物品（牌堆、手牌）抖动。

改造点
1. 在 0 至 30% 内，把被淘汰者头像画成先放大 1.2 倍并高亮，再被炸成 6 片圆形碎片向四周飞出并淡出（`lowFx` 下改为整体缩小淡出）。
2. 现场座位名牌同步做翻转（`rotateX` 近似：纵向压缩过 0）并切换为灰紫色死亡样式（沿用 `plateDeadBorder` 与 `deadStampFill`）。
3. 爆炸瞬间给全桌元素（牌堆、弃牌堆、对手头像）加 2 次 8px 衰减抖动。
4. 标题「轰！被淘汰了」与印章保持。
5. 观战者视角下同样播完整演出，不可点击跳过。

代码提示词

> 修改 `paintBombSequence` 的 `boom` 分支（`bombSequence.ts`）：在 `seg(p, 0, 0.3)` 内对被淘汰者头像先 `scale 1.0 -> 1.2` 并提升亮度，随后在 `seg(p, 0.08, 0.34)` 用确定性种子切为 6 片（`lowFx` 改为整体缩小淡出）圆形碎片向外飞散（速度 380 到 620、旋转）。同一窗口内，让牌桌背景层的牌堆、弃牌堆和其余头像做 2 次 8px 衰减抖动。座位名牌在 `seg(p, 0.08, 0.24)` 内纵向压缩穿过 0 后切换为灰紫样式。保持闪白、火核、粒子、手牌散落、ELIMINATED 印章与标题不变。

生图提示词

> Cartoon card game elimination explosion keyframe, huge orange-white explosion at the center of a card table, a player avatar blown apart into pieces, fur and card shards flying outward, tilted red "ELIMINATED" stamp, bold Chinese text "boom, eliminated", thick outlines, flat saturated palette, dramatic party game UI --ar 16:9

---

### 3.15 回合切换 turn（含 YOUR TURN! 横幅）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 展开 | 0 至 28% | 横向胶囊横幅自中线向两侧展开（`outCubic`），深色底 + 金色描边 |
| 文案 | 即开即显 | 对手回合：`XXX 行动中`；自己回合：`轮到你出牌` 并加重一层金色脉冲 |
| 自己回合加强版 | 额外 500ms | 全屏 `YOUR TURN!` 逐字砸下 + 一圈金环扫过自己头像 + 手牌区上浮 6px |
| 收起 | 78% 至 100% | 横幅向中线收合（`inCubic`） |

本仓库现状：`paintTurn` 仅有 540px 胶囊横幅展开与文案，自己回合与对手回合没有层级差别，也没有 `YOUR TURN!` 的仪式感。

改造点
1. 自己回合时，横幅文字改为金色高亮并加 1.06 倍脉冲；同时叠加全屏 `YOUR TURN!`（字号 56，金色描边 10，逐字 `outBack`，整体 -3 度斜切）与自己头像外围一圈金环扩张。
2. 自己回合时手牌区短促上浮 6px 再落回（`outBack`）。
3. 对手回合保持轻量，避免拖慢对局节奏；时长压到 700ms。

代码提示词

> 修改 `paintTurn`（`effects.ts`）：`meta.params.mine` 为真时，横幅文字使用金色并按 `1 + 0.06 * sin(π * seg(p, 0.2, 0.5))` 脉冲；额外绘制全屏 `YOUR TURN!`（字号 56、描边 10、逐字延迟 50ms 的 `outBack` 入场、整体 `rotate(-3deg)`、`seg(p, 0.15, 0.8)` 可见）与自己头像处金环扩张（半径 34 到 96，`alpha` 0.8 到 0）；`env.scene` 提供手牌区中心时对其做 6px 的 `outBack` 上浮回位。非自己回合仅保留横幅，时长控制在 700ms 左右。`lowFx` 下省略 `YOUR TURN!` 的色散。

生图提示词

> Cartoon card game "YOUR TURN!" banner keyframe, bold golden chunky text slamming across a dark teal card table, golden ring expanding around the player avatar, soft vignette, thick outlines, flat saturated party game UI, celebratory but punchy --ar 16:9

---

### 3.16 组合 combo（两张 / 三张 / 汉堡猫等）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 展开 | 0 至 16% | N 张同名牌扇形展开，带金色光晕与 `outBack` 弹入 |
| 齐聚 | 16% 至 24% | 展开回收到中央叠放，外圈金色冲击环 |
| 发射 | 24% 至 50% | 卡组沿抛物线飞向目标，2 张以上时留金色残影拖尾 |
| 命中 | 46% 至 70% | 目标位置白色冲击环 + 8 颗金色四角星 |
| 标记与台词 | 16% 至 100% | 中央显示 `×N 组合`，下方台词（如汉堡猫「汉堡猫合体！」） |

本仓库现状：`paintPlay` 的 `comboCount > 1` 分支已实现扇形展开、回收、飞向目标、残影、命中冲击环、8 颗星与「×N 组合」文字。差距在于缺台词与命中时目标头像弹跳，以及 5 张（汉堡猫系列）未做专属演出。

改造点
1. 中央台词文案按组合类型：通用「×N 组合」、同名猫牌（汉堡猫/冰淇淋猫/薯条猫/炸鸡猫/卷饼猫）显示各自喊话，如「汉堡猫合体！」。
2. 命中时目标头像做 6px 上弹回位 + 2 次衰减抖动。
3. 5 张组合（`n === 5`）命中后补一次全屏金边脉冲（`alpha` 0.25 边框）并延长 150ms。
4. 命中星点从 4 角改为 6 颗（`lowFx` 3 颗）。

代码提示词

> 修改 `paintPlay` 的组合分支（`effects.ts`）：`hit` 窗口内让目标头像 `translateY(-6 * sin(π * hit))` 并叠加 2 次 5px 衰减水平抖动；星点数量改为 6 颗（`lowFx` 3 颗）。台词优先取 `cardLines.ts` 中组合牌的 `comboZh`（汉堡猫「汉堡猫合体！」、冰淇淋猫「冰淇淋猫合体！」、薯条猫「薯条猫合体！」、炸鸡猫「炸鸡猫合体！」、卷饼猫「卷饼猫合体！」），缺省为 `×N 组合`。`n === 5` 时命中后追加一次 150ms 全屏金色边框脉冲。

生图提示词

> Cartoon card game combo keyframe, five identical cat cards fanning out in the center with golden glow, then flying as a pack toward a target avatar, impact shock ring and golden star sparkles, bold "x5 COMBO" label, thick outlines, flat saturated party game UI --ar 16:9

---

### 3.17 胜利 win（关键演出，不可跳过）

参考演出
| 阶段 | 时间 | 画面 |
| --- | --- | --- |
| 压暗 | 0 至 50% | 全屏压暗至 90%，胜者头像从座位放大飞到中央，外圈金色光晕 |
| 逐字 | 15% 至 70% | `WINNER` 六个字母逐个 `outBack` 砸下（每字延迟 60ms，总宽约 250px） |
| 皇冠与名条 | 50% 至 100% | 头像上方出现皇冠或星冠，下方名条「XXX 获胜」 |
| 彩带 | 60% 至 100% | 金色纸屑 / 彩色星星从顶部两侧向下飘落 |

本仓库现状：`paintWin` 有压暗、头像飞行与光晕、逐字 WINNER、胜者名条；缺皇冠、彩带与胜者头像回弹。

改造点
1. 胜者头像入场后弹一下（`outBack` 1.0 -> 1.1 -> 1.0）。
2. 头像上方绘制一顶金色皇冠（三尖三角 + 三颗宝石），延迟到 0.5 入场。
3. 顶部落下 18 至 24 颗（`lowFx` 8 颗）金色/粉色小纸屑，带水平摆动与旋转，持续到结束。
4. `WINNER` 字样下方名条改成金底深字或加大字号（22 -> 24），避免在大屏上显得弱。
5. 保留现有不可跳过与完整播放。

代码提示词

> 修改 `paintWin`（`effects.ts`）：头像 `ease` 到位后在 `seg(p, 0.4, 0.6)` 做一次 `outBack` 1.0 -> 1.1 -> 1.0 回弹；`seg(p, 0.45, 0.65)` 在头像上方绘制金色皇冠（三尖、宽 86、三颗 `#fc416a` 宝石）；`seg(p, 0.55, 1)` 从顶部两侧用确定性种子落下 20 颗（`lowFx` 8 颗）金粉纸屑（带左右 14px 正弦摆动与自转）。名条文字字号提到 24。保持压暗、头像飞行、逐字 WINNER 与不可跳过约束。

生图提示词

> Cartoon card game winner celebration keyframe, winning avatar enlarged in the center with golden halo and crown, bold "WINNER" letters popping one by one, gold and pink confetti falling, dark vignette, thick outlines, flat saturated party game UI, joyful chaotic finale --ar 16:9

---

### 3.18 细节反馈 tap / 选牌 / 头像反应

参考演出
| 动作 | 画面 |
| --- | --- |
| 轻点 tap | 手牌区一圈小冲击环（半径 10 到 60，`lowFx` 关闭阴影） |
| 选牌 | 选中卡牌上浮 12px 并放大 1.08 倍，外圈金色描边脉冲；再次点击回落 |
| 可出牌高亮 | 手牌可交互时牌底描边做 1.2s 周期的金色呼吸 |
| 头像反应 | 受击时头像窗口抖动 + 红色边缘闪 1 帧；淘汰时头像变灰并叠淘汰印章 |
| 倒计时 | 回合剩余时间低于 5 秒时，进度条转红并开始脉冲；归零时头像旁出现红色感叹号气泡 |

本仓库现状：`paintTap` 已有冲击环；选牌上浮与手牌高亮由 DOM 层负责；头像受击与倒计时需要以现有 UI 状态为准。

改造点（仅表现层，不改任何计时或判定）

1. 选牌上浮幅度与放大系数统一为 12px / 1.08，回落用 `outCubic`。
2. 回合倒计时最后 5 秒进度条换 `#fc416a` 并以 0.5s 周期脉冲。
3. 可出牌高亮时，手牌描边亮度在 `#ffdc59` 与 `#fff1a7` 间循环。

代码提示词

> 只修改手牌与头像的样式层代码，不触碰状态机与计时逻辑：选中卡牌 `translateY(-12px) scale(1.08)`，回落 `cubic-bezier(0.33, 1, 0.68, 1)`；回合剩余时间 ≤ 5 秒时进度条颜色改为 `#fc416a` 并加 0.5s 透明度脉冲动画；可出牌手牌描边在 `#ffdc59` 与 `#fff1a7` 间做 1.2s 循环。所有动画在 `prefers-reduced-motion` 与 `lowFx` 下停用。

生图提示词

> Cartoon card game hand UI state sheet, one card selected and floating above the fan with golden outline glow, other cards resting with subtle breathing glow, dark teal table, thick outlines, flat playful style --ar 16:9

---

## 4. 与现有实现的差距与改造优先级

| 优先级 | 动作 | 现状 | 差距 | 改造文件 |
| --- | --- | --- | --- | --- |
| P0 | 出牌 play | 只有牌名文字 | 缺专属台词、光晕、推镜 | `effects.ts`、新增 `cardLines.ts` |
| P0 | 淘汰 boom | 中央爆炸 + 印章 | 被淘汰者头像没有炸飞 / 变灰过程，缺整桌抖动 | `bombSequence.ts`、`renderer.ts`（头像层） |
| P0 | 胜利 win | 头像 + WINNER | 缺皇冠、彩带、回弹 | `effects.ts` |
| P0 | 回合 turn | 简单横幅 | 自己回合无区分、缺 YOUR TURN | `effects.ts` |
| P1 | 休想 nope | 右侧飞入 | 起点不从反制者方向来、缺台词、缺画面撕裂 | `actionSequence.ts` |
| P1 | 抽牌 draw | 基础弧线 | 缺蓄力收缩、落点反馈、手牌下压 | `effects.ts` |
| P1 | 预见未来 seeFuture | 三张翻牌 | 缺翻面高光、牌名小标、台词 | `actionSequence.ts` |
| P1 | 攻击 attack | 爪痕 + x2 | 缺目标震动、屏幕回弹、台词、叠层显示 | `actionSequence.ts` |
| P2 | 发牌 deal | 连续飞行 | 缺牌堆泵动、落点环、扫光 | `effects.ts` |
| P2 | 跳过 skip | 扫条 + 猫爪 | 缺斜切速度感、目标下沉、台词 | `actionSequence.ts` |
| P2 | 洗牌 shuffle | 交错 + 箭头 | 缺残影、乱流粒子、台词 | `actionSequence.ts` |
| P2 | 恩惠 favor | 光束 + 爱心 | 缺台词、猫头点头、爱心颜色交替 | `actionSequence.ts` |
| P2 | 拆除 defuse | 已完整 | 缺转色闪屏、指针回摆 | `bombSequence.ts` |
| P2 | 放回 insert | 已完整 | 缺指针、刻度、回弹 | `effects.ts`、`insertion.ts` |
| P2 | 组合 combo | 已完整 | 缺台词、目标弹跳、五张加强 | `effects.ts` |
| P2 | 交牌 give | 已完整 | 缺角星、接收方弹跳、牌名小字 | `effects.ts` |
| P3 | 抽到炸弹 bomb | 已完整 | 缺心跳暗角、卡牌碎片、标题斜切 | `bombSequence.ts` |

说明：P0 是与对标产品体感差距最大的四项；P1 为机制类动作的明确缺口；P2 为锦上添花；P3 为锦上细节。

---

## 5. 可直接复用的通用提示词

### 5.1 给生图 / 生视频模型的风格系统提示词

> Stylized cartoon party card game UI animation keyframe, flat saturated colors, thick dark ink outlines (6-12px), chunky rounded shapes, golden accent (#ffdc59), bold impact text with heavy outline, comic speed lines, shockwave rings and radial burst rays, sparkles and confetti, dark teal felt table background, centered dramatic composition, playful chaotic mood, clean vector-like rendering, no photorealism, game UI motion study, 16:9

### 5.2 给编码 AI 的改造系统提示词

> 你在改造一个网页卡牌游戏（React + TypeScript + Canvas 2D）的牌桌演出。约束如下：1）只改表现层文件（`apps/game-web/src/table/canvas/*`、`apps/game-web/src/visual/*` 与样式层），不触碰规则引擎、服务端协议与状态机；2）绘制代码只读取 `AnimMeta` 的公开字段与进度 p，不读取任何引擎状态，隐藏信息场景（预见未来、偷牌、交牌）只画卡背；3）所有随机效果使用确定性种子函数，不接受同帧漂移；4）`lowFx` 下减少粒子数量并关闭阴影模糊与色散，`flash` 关闭时禁止全屏白闪改用边框脉冲；5）动画时长不得拖慢对局，除 `bomb`/`boom` 外均允许点击跳过；6）沿用现有色板与缓动（`EASE.outCubic/outBack/inCubic/inOutCubic`）；7）改完运行 `pnpm --filter @bombcat/game-web test`、`typecheck`、`build`，全部通过后才算完成，并单独提交一次 commit。

### 5.3 单动作改造任务模板

> 【动作】<动作名>（选择器 `<EffectKind>`）
> 【目标】参考 Exploding Kittens 2 的演出节拍，把现有 `paint*` 分支补齐为「预备 -> 爆发 -> 余韵」三段。
> 【文件】<具体文件与函数名>
> 【要求】<从第 3 节对应条目摘录 2 至 4 条改造点>
> 【验收】`effect-gallery` 中示例可完整播放；`lowFx` 与 `flash` 两种设置下均不报错且信息可读；现有测试全绿；不出现牌面泄露。
