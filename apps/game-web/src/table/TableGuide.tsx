import './tableGuide.css';
import { useState } from 'react';
import { Modal, spriteStyle } from '../design/ui';
import { RULE_SECTIONS, RULE_SOURCE } from '../content/rules';

const chapters = [
  [
    '回合与生存',
    [
      [4, '轮到你时', '可以先出任意张合法的牌，也可以不出。', '抽一张牌结束当前回合。活到最后就赢了。'],
      [3, '抽到猫咪炸弹', '有拆除牌就能解除危险，再秘密放回炸弹。', '没有拆除牌，或主动放弃拆除，都会出局。'],
      [2, '放回位置', '第 1 张就是牌堆顶，下一次抽牌就会抽到。', '选第 3 张，前面就有两张牌。'],
    ],
  ],
  [
    '行动与反制',
    [
      [13, '跳过  /  攻击', '跳过可以免抽一次。攻击会结束你的行动，', '让下家连续进行两个回合。'],
      [1, '预见未来  /  洗混', '预见未来可以查看牌堆顶的三张牌。', '洗混会打乱牌堆，炸弹也会换位置。'],
      [
        15,
        '休想  /  恩惠',
        '休想能反制行动和其他休想，不能阻止抽牌。',
        '用恩惠指定一位玩家，由对方选一张牌给你。',
      ],
    ],
  ],
  [
    '猫咪组合',
    [
      [
        0,
        '同名两张  ·  随机偷牌',
        '连点同一组猫牌两次，再点击组合出牌。',
        '点头像或名字，从对方手中随机拿走一张。',
      ],
      [9, '同名三张  ·  指定索取', '选好对手，再指定想要的牌。', '如果对方没有这张牌，三张猫牌退回手中。'],
      [
        12,
        '五种不同  ·  回收弃牌',
        '每种猫牌各选一张，再从弃牌堆取回一张。',
        '弃牌堆为空时无法使用这套组合。',
      ],
    ],
  ],
] as const;

export function TableGuide({ close, gallery }: { close: () => void; gallery: () => void }) {
  const [chapter, setChapter] = useState(0);
  return (
    <Modal title="游戏规则" onClose={close}>
      <div className="table-guide">
        <nav aria-label="规则章节">
          {chapters.map(([title], i) => (
            <button key={title} aria-pressed={i === chapter} onClick={() => setChapter(i)}>
              {title}
            </button>
          ))}
          <button aria-pressed={chapter === 3} onClick={() => setChapter(3)}>
            完整规则
          </button>
        </nav>
        <section key={chapter}>
          {chapter === 3 ? (
            <>
              {RULE_SECTIONS.map((section) => (
                <details key={section.id}>
                  <summary>{section.title}</summary>
                  <ul className="bc-rule-list">
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </details>
              ))}
              <small>{RULE_SOURCE}</small>
            </>
          ) : (
            chapters[chapter]?.[1].map(([id, title, a, b]) => (
              <article key={title}>
                <span className="guide-sprite" style={spriteStyle(id)} />
                <div>
                  <strong>{title}</strong>
                  <p>{a}</p>
                  <p>{b}</p>
                </div>
              </article>
            ))
          )}
        </section>
        <footer>
          {import.meta.env.DEV && <button onClick={gallery}>特效图鉴</button>}
          <button className="done" onClick={close}>
            返回
          </button>
        </footer>
      </div>
    </Modal>
  );
}
