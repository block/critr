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
  expect(box.coordinateSpace).toBe('image');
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

test('older boxes stay relative to the preview alongside new image boxes', async ({ page }) => {
  const id = await openStudio(page);
  await upload(page, ['Portrait'], 1800);
  const { items } = await readBoard(page, id);
  const box = { x: 0.2, y: 0.16, w: 0.35, h: 0.15 };
  const legacy = await page.request.post(`/api/boards/${id}/critiques`, {
    data: {
      text: 'Keep the original green.',
      timeline: [{ t: 0, type: 'region', itemId: items[0].id, box }]
    }
  });
  await expect(legacy).toBeOK();
  await page.reload();
  await boxDetail(page);
  await submitNote(page, 'New selection');
  await expect(page.locator('.seg-card').getByText('Older selection', { exact: true })).toHaveCount(
    1
  );
  await expect(page.locator('.seg-card').getByText('Crop', { exact: true })).toHaveCount(1);
  await button(page, 'Close notes').click();
  const figure = page.locator('figure').first();
  await figure.hover();
  const saved = figure.locator('.pin-region-box.saved');
  await expect(saved).toHaveCount(2);
  const older = saved.filter({ hasText: '01' });
  await expect(older).toBeInViewport({ ratio: 1 });
  await expect(page.getByText(/redraw older selections/i)).toBeVisible();
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 900 });
    const preview = await figure.boundingBox();
    const region = await older.boundingBox();
    if (!preview || !region) throw new Error('Missing preview or saved region');
    expect((region.y - preview.y) / preview.height).toBeCloseTo(box.y, 3);
    expect(region.height / preview.height).toBeCloseTo(box.h, 3);
  }
  const board = await readBoard(page, id);
  expect(board.critiques[0].segments[0].box).toEqual(box);
  const result = await page.request.post(`/api/boards/${id}/export`, { data: {} });
  await expect(result).toBeOK();
  const { markdown } = await result.json();
  expect(markdown).toMatch(/Keep the original green.*older selection may not match the preview/);
  expect(markdown).not.toMatch(/New selection.*older selection may not match the preview/);
});
