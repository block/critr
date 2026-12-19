import { button, expect, openStudio, readBoard, test, upload } from './studio.ts';

test('create, rename, upload, undo and reload a board', async ({ page }) => {
  const id = await openStudio(page);
  await page.getByLabel('Board title').fill('Materials');
  await upload(page, ['Linen', 'Clay']);
  await expect.poll(async () => (await readBoard(page, id)).title).toBe('Materials');
  const savedPinIds = async () => (await readBoard(page, id)).items.map((item) => item.id);
  const [linenId, clayId] = await savedPinIds();

  await page.locator('figure').first().hover();
  await button(page, 'Remove from board').first().click();
  await expect(button(page, 'Select Linen')).toHaveCount(0);
  await expect.poll(savedPinIds).toEqual([clayId]);

  await button(page, 'Undo remove pin').click();
  await expect(button(page, 'Undo remove pin')).toHaveCount(0);
  await expect.poll(savedPinIds).toEqual([linenId, clayId]);

  await page.reload();
  await expect(page.getByLabel('Board title')).toHaveValue('Materials');
  await expect(page.locator('.pin-title-pill')).toHaveText(['Linen', 'Clay']);
});
