import fsSync from 'node:fs';
import path from 'node:path';

export function resolveBin(envKey: string, name: string): string {
  const configured = process.env[envKey];
  if (configured) return configured;
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
    const candidate = path.join(dir, name);
    if (fsSync.existsSync(candidate)) return candidate;
  }
  return name;
}
