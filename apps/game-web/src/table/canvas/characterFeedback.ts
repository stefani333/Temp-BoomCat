import { PALETTE } from '../../visual/tokens';
import { box, withLocal } from './primitives';

export function paintReticle(ctx: CanvasRenderingContext2D, x: number, y: number, pulse: number) {
  withLocal(ctx, x, y, 0, () => {
    ctx.scale(1 + pulse * .08, 1 + pulse * .08);
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.white;
    ctx.stroke();
    ctx.strokeStyle = ctx.fillStyle = '#ed3248';
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(17, 0);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  });
}

export function paintCatReaction(ctx: CanvasRenderingContext2D, x: number, y: number,
  size: number, mood: 'out' | 'startled' | 'happy') {
  withLocal(ctx, x, y, 0, () => {
    const out = mood === 'out';
    const ink = PALETTE.ink;
    const paper = PALETTE.white;
    const face = out ? ink : mood === 'happy' ? '#ffcb57' : '#ff9175';
    const mark = out ? paper : ink;
    ctx.scale(size / 64, size / 64);
    box(ctx, -32, -32, 64, 64, 32, paper, ink, 3);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(-19, -21);
    ctx.lineTo(-8, -14);
    ctx.quadraticCurveTo(0, -16, 8, -14);
    ctx.lineTo(19, -21);
    ctx.lineTo(22, 0);
    ctx.bezierCurveTo(26, 29, -26, 29, -22, 0);
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = ctx.fillStyle = mark;
    for (const eye of [-10, 10]) {
      ctx.beginPath();
      if (out) {
        ctx.moveTo(eye - 4, -6);
        ctx.lineTo(eye + 4, 2);
        ctx.moveTo(eye + 4, -6);
        ctx.lineTo(eye - 4, 2);
      } else if (mood === 'happy') {
        ctx.moveTo(eye - 4, 0);
        ctx.quadraticCurveTo(eye, -8, eye + 4, 0);
      } else {
        ctx.arc(eye, -3, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.stroke();
    }
    if (out) {
      box(ctx, -9, 7, 18, 7, 3, paper);
      ctx.fillStyle = ink;
      for (const tooth of [-4, 2]) ctx.fillRect(tooth, 7, 2, 7);
    } else {
      ctx.beginPath();
      if (mood === 'happy') {
        ctx.moveTo(-6, 6);
        ctx.quadraticCurveTo(0, 16, 6, 6);
      } else ctx.arc(0, 10, 4, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
}
