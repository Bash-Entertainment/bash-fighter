// Draws a fighter's real match silhouette as an SVG string. The game's own
// drawing functions only need a handful of Graphics methods, so this records
// those calls as SVG elements and the guide always shows the current shapes.
import type { Graphics } from 'pixi.js';
import { NEUTRAL_POSE } from '../../../render/src/fighter-pose.ts';
import { drawSilhouetteForCharacter } from '../../../render/src/silhouette-dispatch.ts';

interface Style { color: number; alpha?: number; width?: number }

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const round = (n: number): number => Math.round(n * 100) / 100;

class SvgRecorder {
  readonly elements: string[] = [];
  private path = '';
  private painted = false;
  private minX = Infinity;
  private minY = Infinity;
  private maxX = -Infinity;
  private maxY = -Infinity;

  private add(segment: string, points: readonly number[]): this {
    if (this.painted) {
      this.path = '';
      this.painted = false;
    }
    this.path += segment;
    for (let i = 0; i < points.length; i += 2) {
      const x = points[i] as number;
      const y = points[i + 1] as number;
      this.minX = Math.min(this.minX, x);
      this.maxX = Math.max(this.maxX, x);
      this.minY = Math.min(this.minY, y);
      this.maxY = Math.max(this.maxY, y);
    }
    return this;
  }

  moveTo(x: number, y: number): this {
    return this.add(`M${round(x)} ${round(y)}`, [x, y]);
  }

  lineTo(x: number, y: number): this {
    return this.add(`L${round(x)} ${round(y)}`, [x, y]);
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number): this {
    return this.add(`Q${round(cx)} ${round(cy)} ${round(x)} ${round(y)}`, [cx, cy, x, y]);
  }

  closePath(): this {
    this.path += 'Z';
    return this;
  }

  poly(points: number[], close = true): this {
    for (let i = 0; i < points.length; i += 2) {
      const x = points[i] as number;
      const y = points[i + 1] as number;
      if (i === 0) this.moveTo(x, y);
      else this.lineTo(x, y);
    }
    return close ? this.closePath() : this;
  }

  rect(x: number, y: number, w: number, h: number): this {
    return this.poly([x, y, x + w, y, x + w, y + h, x, y + h]);
  }

  roundRect(x: number, y: number, w: number, h: number, radius: number): this {
    const r = Math.min(radius, w / 2, h / 2);
    this.moveTo(x + r, y).lineTo(x + w - r, y).quadraticCurveTo(x + w, y, x + w, y + r);
    this.lineTo(x + w, y + h - r).quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    this.lineTo(x + r, y + h).quadraticCurveTo(x, y + h, x, y + h - r);
    return this.lineTo(x, y + r).quadraticCurveTo(x, y, x + r, y).closePath();
  }

  ellipse(cx: number, cy: number, rx: number, ry: number): this {
    const [a, b] = [round(rx), round(ry)];
    const arc = (x: number): string => `A${a} ${b} 0 1 0 ${round(x)} ${round(cy)}`;
    return this.add(
      `M${round(cx - rx)} ${round(cy)}${arc(cx + rx)}${arc(cx - rx)}Z`,
      [cx - rx, cy - ry, cx + rx, cy + ry],
    );
  }

  circle(cx: number, cy: number, r: number): this {
    return this.ellipse(cx, cy, r, r);
  }

  fill(style: Style): this {
    const alpha = style.alpha === undefined ? '' : ` fill-opacity="${style.alpha}"`;
    return this.paint(`fill="${hex(style.color)}"${alpha}`);
  }

  stroke(style: Style): this {
    const alpha = style.alpha === undefined ? '' : ` stroke-opacity="${style.alpha}"`;
    return this.paint(`fill="none" stroke="${hex(style.color)}" stroke-width="${style.width ?? 1}"${alpha}`);
  }

  private paint(attributes: string): this {
    this.elements.push(`<path d="${this.path}" ${attributes}/>`);
    this.painted = true;
    return this;
  }

  toSvg(): string {
    const pad = 2;
    const box = [this.minX - pad, this.minY - pad, this.maxX - this.minX + pad * 2, this.maxY - this.minY + pad * 2];
    return `<svg viewBox="${box.map(round).join(' ')}" aria-hidden="true">${this.elements.join('')}</svg>`;
  }
}

export function silhouetteSvg(characterName: string, tint: number): string {
  const recorder = new SvgRecorder();
  drawSilhouetteForCharacter(recorder as unknown as Graphics, tint, 1, NEUTRAL_POSE, characterName);
  return recorder.toSvg();
}
