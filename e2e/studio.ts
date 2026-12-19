import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import type { Board } from '../src/model.ts';

export { expect };
export const test = base.extend({
  baseURL: async ({ browserName }, use) => {
    const home = await mkdtemp(path.join(os.tmpdir(), `critr-${browserName}-`));
    const server = fork('e2e/server.ts', [], {
      execArgv: ['--import', 'tsx'],
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        PORT: '0',
        OPENAI_API_KEY: '',
        ANTHROPIC_API_KEY: '',
        ARENA_ACCESS_TOKEN: ''
      }
    });
    const exited = once(server, 'exit');
    try {
      const [port] = await Promise.race([
        once(server, 'message'),
        exited.then(() => {
          throw new Error('Test server exited');
        })
      ]);
      await use(`http://127.0.0.1:${port}`);
    } finally {
      if (server.connected) server.disconnect();
      await exited;
      await rm(home, { recursive: true, force: true });
    }
  }
});

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export async function openStudio(page: Page) {
  await page.goto('/');
  await expect(page.getByLabel('Board title')).toHaveValue('My First Moodboard');
  const { boards } = await (await page.request.get('/api/boards')).json();
  return boards[0].id as string;
}
export async function readBoard(page: Page, id: string): Promise<Board> {
  return (await (await page.request.get(`/api/boards/${id}`)).json()).board;
}
export async function upload(page: Page, names: string[], height = 200) {
  const data = await page.evaluate((h) => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Missing canvas');
    ['#ff0000', '#00ff00', '#0000ff'].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(0, (i * h) / 3, 300, h / 3);
    });
    return canvas.toDataURL().split(',')[1];
  }, height);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(
      names.map((name) => ({
        name: `${name}.png`,
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64')
      }))
    );
  for (const name of names) await expect(button(page, `Select ${name}`).first()).toBeAttached();
}
export async function submitNote(page: Page, text: string) {
  await button(page, 'Type a quick critique note').click();
  await page.getByRole('textbox', { name: 'Critique note', exact: true }).fill(text);
  await button(page, 'Send note').click();
  await expect(page.getByLabel('Edit critique note').first()).toHaveValue(text);
}
