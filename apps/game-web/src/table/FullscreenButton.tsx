import { useEffect, useState } from 'react';

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element;
  webkitExitFullscreen?: () => void;
};

export function FullscreenButton() {
  const doc = document as WebkitDocument;
  const root = doc.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const isFull = () => Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  const [full, setFull] = useState(isFull);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const change = () => { setFull(isFull()); setFailed(false); };
    const fail = () => setFailed(true);
    doc.addEventListener('fullscreenchange', change);
    doc.addEventListener('webkitfullscreenchange', change);
    doc.addEventListener('fullscreenerror', fail);
    doc.addEventListener('webkitfullscreenerror', fail);
    return () => {
      doc.removeEventListener('fullscreenchange', change);
      doc.removeEventListener('webkitfullscreenchange', change);
      doc.removeEventListener('fullscreenerror', fail);
      doc.removeEventListener('webkitfullscreenerror', fail);
    };
  }, []);

  useEffect(() => {
    if (!failed) return;
    const timer = window.setTimeout(() => setFailed(false), 4200);
    return () => window.clearTimeout(timer);
  }, [failed]);

  async function toggle() {
    try {
      if (isFull()) {
        await (doc.exitFullscreen ?? doc.webkitExitFullscreen)!.call(doc);
      } else {
        await (root.requestFullscreen ?? root.webkitRequestFullscreen)!.call(root);
      }
    } catch {
      setFailed(true);
    }
  }

  const label = full ? '退出全屏' : '进入全屏';
  return <>
    <button className="table-icon stage-fullscreen" aria-label={label} title={label} onClick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={full ? 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
      </svg>
    </button>
    {failed && <span className="toast" role="status">浏览器未允许切换全屏。手机可尝试添加到主屏幕后打开。</span>}
  </>;
}
