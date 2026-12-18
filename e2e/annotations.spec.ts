import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { probeMedia } from '../server/media.ts';
import { button, expect, openStudio, readBoard, submitNote, test, upload } from './studio.ts';

async function boxDetail(page: Page) {
  const figure = page.locator('figure').first();
  await expect(figure).toBeVisible();
  await figure.locator('img').evaluate((image: HTMLImageElement) => image.decode());
  await figure.hover();
  const r = await figure.boundingBox();
  if (!r) throw new Error('No visible image');
  await page.mouse.move(r.x + r.width * 0.2, r.y + r.height * 0.16);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.55, r.y + r.height * 0.31, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText('DETAIL', { exact: true })).toBeVisible();
}

test('the crop from a tall image matches the visible green band', async ({ page }) => {
  const id = await openStudio(page);
  await upload(page, ['Portrait'], 1800);
  await boxDetail(page);
  await submitNote(page, 'Keep the green.');
  const board = await readBoard(page, id);
  const box = board.critiques[0].segments[0].box;
  if (!box) throw new Error('Missing saved detail');
  expect(box.y).toBeGreaterThan(1 / 3);
  expect(box.y + box.h).toBeLessThan(2 / 3);
  const result = await page.request.post(`/api/boards/${id}/export`, { data: {} });
  await expect(result).toBeOK();
  const { exportPath } = await result.json();
  const crop = path.join(exportPath, 'refs/callout-01-portrait.png');
  // The selection is shorter than 5% of the source. Export must preserve its size.
  expect(box.h).toBeLessThan(0.05);
  const { height } = await probeMedia(crop);
  expect(Math.abs(height - box.h * 1800)).toBeLessThanOrEqual(1);
  const pixel = execFileSync(process.env.FFMPEG_BIN || 'ffmpeg', [
    '-loglevel',
    'error',
    '-i',
    crop,
    '-vf',
    'scale=1:1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    '-'
  ]);
  expect([...pixel]).toEqual([0, 255, 0]);
  await button(page, 'Close notes').click();
  await page.setViewportSize({ width: 768, height: 900 });
  const saved = page.locator('.pin-region-box.saved');
  await expect(saved).toHaveCount(1);
  const position = await saved.evaluate((element) => {
    const image = element.closest('figure')?.querySelector('img');
    if (!image) throw new Error('Missing annotated image');
    const bounds = image.getBoundingClientRect();
    const region = element.getBoundingClientRect();
    return {
      x: (region.left - bounds.left) / bounds.width,
      y: (region.top - bounds.top) / bounds.height,
      w: region.width / bounds.width,
      h: region.height / bounds.height
    };
  });
  for (const key of ['x', 'y', 'w', 'h'] as const) {
    expect(position[key]).toBeCloseTo(box[key], 3);
  }
});
