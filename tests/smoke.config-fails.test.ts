import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('smoke: config validation failure', () => {
  it('exits 1 and emits config_invalid event when env is empty', () => {
    const distPath = resolve(process.cwd(), 'dist/index.js');
    if (!existsSync(distPath)) {
      // Plan 04 builds dist/. Skip until that plan runs.
      return;
    }
    const result = spawnSync('node', [distPath], {
      env: { PATH: process.env['PATH'] },
      encoding: 'utf-8',
    });
    expect(result.status).toBe(1);
    const firstLine = result.stdout.trim().split('\n')[0];
    expect(firstLine).toBeTruthy();
    const obj = JSON.parse(firstLine);
    expect(obj.event).toBe('config_invalid');
    expect(Array.isArray(obj.problems)).toBe(true);
  });
});
