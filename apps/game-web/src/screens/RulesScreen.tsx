import { useState } from 'react';
import './rules.css';
import { Button } from '../design/ui';
import { CARD_OVERVIEW, CAT_OVERVIEW, RULE_SECTIONS } from '../content/rules';

interface RulesScreenProps {
  onBack: () => void;
  embedded?: boolean;
}

/** G-10 规则帮助：独立页形态。对局内帮助形态受 PD-10 约束，另行在牌桌以抽屉呈现。 */
export function RulesScreen({ onBack, embedded }: RulesScreenProps) {
  const [active, setActive] = useState('goal');
  const selected = RULE_SECTIONS.find(section => section.id === active)!;
  return (
    <div className={embedded ? 'bc-rules' : 'bc-page clay bc-rules'}>
      <header className="topbar">
        <div>
          <p className="topbar__eyebrow">规则帮助</p>
          <h1 className="bc-title">炸弹猫咪怎么玩</h1>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          返回
        </Button>
      </header>

      <div className="bc-rules__layout">
      <nav className="bc-rules__toc" aria-label="规则章节">
        {RULE_SECTIONS.map(section => (
          <button key={section.id} aria-current={active === section.id ? 'true' : undefined}
            onClick={() => setActive(section.id)} aria-controls="rules-content">
            {section.title}
          </button>
        ))}
      </nav>
      <div key={active} id="rules-content" className="bc-rules__content" role="region" aria-label={selected.title} tabIndex={0}>
        <h2>{selected.title}</h2>
        <ul className="bc-rule-list">
          {selected.items.map(item => <li key={item}>{item}</li>)}
        </ul>
      {active === 'cards' && <section aria-labelledby="cards-title">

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
      </section>}

      </div>
      </div>
    </div>
  );
}
