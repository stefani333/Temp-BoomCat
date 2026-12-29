/*
 * 单机等待页的电脑猫头像：5 套暖色配色、表情与配饰，按槽位区分不同电脑。
 * 玩家头像仍使用首页同一只金渐层照片，保持入口与准备页一致。
 */
const CATS = [
  { key: 'xiaoju', name: '小橘', bg: '#ffd67d', fur: '#f59a3c', shade: '#dd7c24', dark: '#6b3410', cheek: '#ff9d78', eyes: 'happy', extra: 'star' },
  { key: 'naigai', name: '奶盖', bg: '#fff0cf', fur: '#f6dfb8', shade: '#dfbd88', dark: '#7a5227', cheek: '#ffb39b', eyes: 'wink', extra: 'bow' },
  { key: 'zhima', name: '芝麻', bg: '#d8c2ac', fur: '#8b6b52', shade: '#6b4e3a', dark: '#35251a', cheek: '#d99f86', eyes: 'round', extra: 'patch' },
  { key: 'doubao', name: '豆包', bg: '#ffc7a1', fur: '#f3b184', shade: '#dd8f5f', dark: '#6d3618', cheek: '#ff8f7a', eyes: 'sleepy', extra: 'blush' },
  { key: 'buding', name: '布丁', bg: '#ffe0a6', fur: '#d58a45', shade: '#b56b2d', dark: '#4f2810', cheek: '#ffa56d', eyes: 'sparkle', extra: 'stripes' },
] as const;

function Eyes({ eyes, dark }: { eyes: (typeof CATS)[number]['eyes']; dark: string }) {
  if (eyes === 'happy') {
    return (
      <>
        <path d="M20.5 33.5 Q23.5 29.5 26.5 33.5 M37.5 33.5 Q40.5 29.5 43.5 33.5" fill="none" stroke={dark} strokeWidth="2.8" strokeLinecap="round" />
      </>
    );
  }
  if (eyes === 'wink') {
    return (
      <>
        <circle cx="23.5" cy="33" r="2.8" fill={dark} />
        <circle cx="22.6" cy="32" r="0.9" fill="#fff" />
        <path d="M37.5 33.5 Q40.5 30 43.5 33.5" fill="none" stroke={dark} strokeWidth="2.8" strokeLinecap="round" />
      </>
    );
  }
  if (eyes === 'round') {
    return (
      <>
        <circle cx="23.5" cy="33" r="3.2" fill={dark} />
        <circle cx="40.5" cy="33" r="3.2" fill={dark} />
        <circle cx="22.5" cy="31.8" r="1" fill="#fff" />
        <circle cx="39.5" cy="31.8" r="1" fill="#fff" />
      </>
    );
  }
  if (eyes === 'sleepy') {
    return (
      <>
        <path d="M20.5 33 Q23.5 36.5 26.5 33 M37.5 33 Q40.5 36.5 43.5 33" fill="none" stroke={dark} strokeWidth="2.8" strokeLinecap="round" />
      </>
    );
  }
  return (
    <>
      <circle cx="23.5" cy="33" r="3.3" fill={dark} />
      <circle cx="40.5" cy="33" r="3.3" fill={dark} />
      <path d="M23.5 29.5 L24.7 32 L27.2 33 L24.7 34 L23.5 36.5 L22.3 34 L19.8 33 L22.3 32 Z" fill="#fff7c8" />
      <path d="M40.5 29.5 L41.7 32 L44.2 33 L41.7 34 L40.5 36.5 L39.3 34 L36.8 33 L39.3 32 Z" fill="#fff7c8" />
    </>
  );
}

function Extra({ extra, dark, shade }: { extra: (typeof CATS)[number]['extra']; dark: string; shade: string }) {
  if (extra === 'star') {
    return <path d="M48 10.5 L50 14.5 L54.5 15 L51.2 18.2 L52.1 22.7 L48 20.5 L43.9 22.7 L44.8 18.2 L41.5 15 L46 14.5 Z" fill="#fff2a8" stroke={dark} strokeWidth="1.3" strokeLinejoin="round" />;
  }
  if (extra === 'bow') {
    return (
      <>
        <path d="M18 10 Q11.5 6 10.5 11 Q9.5 16 17 14.5 Z M18 10 Q24.5 6 25.5 11 Q26.5 16 19 14.5 Z" fill="#ff8b7a" stroke={dark} strokeWidth="1.3" strokeLinejoin="round" />
        <circle cx="18.5" cy="12.2" r="2.1" fill="#ffd05a" stroke={dark} strokeWidth="1.1" />
      </>
    );
  }
  if (extra === 'patch') {
    return <ellipse cx="23" cy="33" rx="7" ry="6" fill="#f7e8d2" opacity=".7" />;
  }
  if (extra === 'blush') {
    return (
      <>
        <circle cx="17" cy="40.5" r="4" fill="#ff8f7a" opacity=".55" />
        <circle cx="47" cy="40.5" r="4" fill="#ff8f7a" opacity=".55" />
        <path d="M29 46.5 Q32 51.5 35 46.5 Z" fill="#ff7f86" stroke={dark} strokeWidth="1.2" strokeLinejoin="round" />
      </>
    );
  }
  return (
    <>
      <path d="M27 20 L28.5 25.5 M32 19 L32 25 M37 20 L35.5 25.5" fill="none" stroke={shade} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M14 38 L18.5 39.5 M14.5 42.5 L18.5 42.5" fill="none" stroke={shade} strokeWidth="2" strokeLinecap="round" />
    </>
  );
}

export function SoloCatAvatar({ index }: { index: number }) {
  const cat = CATS[index % CATS.length]!;
  const stripes = cat.extra === 'star' || cat.extra === 'stripes';
  return (
    <span className="solo-avatar solo-avatar--cat" data-cat={cat.key} style={{ background: cat.bg }} aria-hidden="true">
      <svg viewBox="0 0 64 64">
        <path d="M12 27 L10 8 L26 18 Z" fill={cat.fur} stroke={cat.dark} strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M52 27 L54 8 L38 18 Z" fill={cat.fur} stroke={cat.dark} strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M14.5 22 L13.5 13 L21 18 Z M49.5 22 L50.5 13 L43 18 Z" fill="#ffb39d" opacity=".85" />
        <circle cx="32" cy="36" r="18" fill={cat.fur} stroke={cat.dark} strokeWidth="2.5" />
        {stripes ? <path d="M27 20.5 L28.5 25 M32 19.5 L32 24.5 M37 20.5 L35.5 25" fill="none" stroke={cat.shade} strokeWidth="2.2" strokeLinecap="round" /> : null}
        <Extra extra={cat.extra} dark={cat.dark} shade={cat.shade} />
        <ellipse cx="32" cy="43" rx="10" ry="7" fill="#fff4df" opacity=".9" />
        <Eyes eyes={cat.eyes} dark={cat.dark} />
        <circle cx="17.5" cy="41" r="3" fill={cat.cheek} opacity=".55" />
        <circle cx="46.5" cy="41" r="3" fill={cat.cheek} opacity=".55" />
        <path d="M30 40.5 L34 40.5 L32 43 Z" fill="#b3543a" />
        <path d="M32 43 Q29.5 46 27 44.2 M32 43 Q34.5 46 37 44.2" fill="none" stroke={cat.dark} strokeWidth="1.7" strokeLinecap="round" />
        <path d="M20 42 L13 40 M20 45 L13.5 46 M44 42 L51 40 M44 45 L50.5 46" fill="none" stroke={cat.dark} strokeWidth="1.4" strokeLinecap="round" opacity=".55" />
      </svg>
    </span>
  );
}
