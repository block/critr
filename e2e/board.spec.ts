import { button, expect, openStudio, readBoard, test, upload } from './studio.ts';

test('create, rename, upload, undo and reload a board', async ({ page }) => {
  const id = await openStudio(page);
  await page.getByLabel('Board title').fill('Materials');
  await upload(page, ['Linen', 'Clay']);
  await expect.poll(async () => (await readBoard(page, id)).title).toBe('Materials');
  await page.locator('figure').first().hover();
  await button(page, 'Remove from board').first().click();
  await expect(button(page, 'Select Linen')).toHaveCount(0);
  await button(page, 'Undo remove pin').click();
  await expect(button(page, 'Undo remove pin')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Board title')).toHaveValue('Materials');
  await expect(page.locator('.pin-title-pill')).toHaveText(['Linen', 'Clay']);
});
