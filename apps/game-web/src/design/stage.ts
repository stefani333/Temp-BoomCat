// 桌面窗口相当于一块等比缩放的横屏手机。宽高比超出范围时留边，不拉伸。
export function fitLandscape(width: number, height: number) {
  const ratio = Math.max(16 / 9, Math.min(width / height, 20 / 9));
  const logicalHeight = Math.max(360, Math.min(405, height, width / ratio));
  const logicalWidth = logicalHeight * ratio;
  return {
    width: logicalWidth,
    height: logicalHeight,
    scale: Math.min(width / logicalWidth, height / logicalHeight),
  };
}

export function setupStage() {
  const root = document.documentElement;
  const touch = window.matchMedia('(pointer: coarse)');
  function resize() {
    root.toggleAttribute('data-desktop-stage', !touch.matches);
    if (touch.matches || !window.innerWidth || !window.innerHeight) return;
    const stage = fitLandscape(window.innerWidth, window.innerHeight);
    root.style.setProperty('--stage-width', stage.width + 'px');
    root.style.setProperty('--stage-height', stage.height + 'px');
    root.style.setProperty('--stage-scale', String(stage.scale));
  }
  resize();
  window.addEventListener('resize', resize);
  touch.addEventListener('change', resize);
  import.meta.hot?.dispose(() => {
    window.removeEventListener('resize', resize);
    touch.removeEventListener('change', resize);
  });
}
