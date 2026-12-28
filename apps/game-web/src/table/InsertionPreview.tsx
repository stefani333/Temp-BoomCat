import { useLayoutEffect, useRef } from 'react';
import { loadAtlas } from './canvas/atlas';
import { insertion } from './canvas/insertion';

export function InsertionPreview({ count, index }: { count: number; index: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const redraw = useRef<() => void>(() => {});
  const atlas = useRef<ReturnType<typeof loadAtlas> | null>(null);
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const images = atlas.current ??= loadAtlas(() => redraw.current());
    redraw.current = () => {
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      insertion(ctx, images, count, index);
    };
    redraw.current();
    return () => { redraw.current = () => {}; };
  }, [count, index]);
  return <canvas ref={canvas} width={940} height={1020} aria-label="秘密放回预览" />;
}
