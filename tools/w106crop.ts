import { createCanvas, loadImage } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
const img = await loadImage('shots/w106/stills-w106.png');
const crop = async (sx: number, sy: number, w: number, h: number, out: string) => {
  const c = createCanvas(w * 2, h * 2);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, sx, sy, w, h, 0, 0, w * 2, h * 2);
  writeFileSync(out, c.toBuffer('image/png'));
};
await crop(0, 340, 420, 340, 'shots/w106/crop-land010.png');
await crop(420, 340, 420, 340, 'shots/w106/crop-land020.png');
await crop(840, 340, 420, 340, 'shots/w106/crop-land030.png');
await crop(0, 680, 420, 340, 'shots/w106/crop-land040.png');
console.log('ok');
