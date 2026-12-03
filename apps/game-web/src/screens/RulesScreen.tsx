import { Button } from '../design/ui';
import { CARD_OVERVIEW, CAT_OVERVIEW, RULE_SECTIONS, RULE_SOURCE } from '../content/rules';

interface RulesScreenProps {
  onBack: () => void;
  embedded?: boolean;
}

/** G-10 规则帮助：独立页形态。对局内帮助形态受 PD-10 约束，另行在牌桌以抽屉呈现。 */
export function RulesScreen({ onBack, embedded }: RulesScreenProps) {
  return (
    <div className={embedded ? 'bc-rules' : 'bc-page bc-rules'}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">规则帮助</p>
          <h1 className="bc-title">炸弹猫咪怎么玩</h1>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          返回
        </Button>
      </header>

      <nav className="bc-rules__toc" aria-label="规则章节">
        {RULE_SECTIONS.map(section => (
          <a key={section.id} href={`#${section.id}`}>
            {section.title}
          </a>
        ))}
      </nav>

      <section className="panel" aria-labelledby="cards-title">
        <h2 id="cards-title">卡牌一览</h2>
        <div style={{ overflowX: 'auto' }}>
          <table className="bc-card-table">
            <thead>
              <tr>
                <th scope="col">卡牌</th>
                <th scope="col">数量</th>
                <th scope="col">效果</th>
              </tr>
            </thead>
            <tbody>
              {CARD_OVERVIEW.map(card => (
                <tr key={card.type}>
                  <td>
                    <strong>{card.name}</strong>
                  </td>
                  <td>{card.count}</td>
                  <td>{card.effect}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="panel__note" style={{ marginTop: 12 }}>
          五种特殊猫咪：{CAT_OVERVIEW.join('、')}，每种各 4 张。
        </p>
      </section>

      {RULE_SECTIONS.map(section => (
        <section className="panel" key={section.id} id={section.id}>
          <h2>{section.title}</h2>
          <ul className="bc-rule-list">
            {section.items.map(item => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}

      <p className="bc-note">{RULE_SOURCE}</p>
    </div>
  );
}
