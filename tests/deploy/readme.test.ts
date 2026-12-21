import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';

const README_PATH = resolve(process.cwd(), 'README.md');
const ENV_EXAMPLE_PATH = resolve(process.cwd(), '.env.example');

function parseEnvKeys(text: string): string[] {
  return text
    .split('\n')
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => l.split('=')[0].trim())
    .filter(Boolean);
}

const envKeys = parseEnvKeys(readFileSync(ENV_EXAMPLE_PATH, 'utf8'));

let readme = '';

describe('README.md', () => {
  beforeAll(() => {
    if (existsSync(README_PATH)) {
      readme = readFileSync(README_PATH, 'utf8');
    }
  });

  it('exists', () => {
    expect(existsSync(README_PATH)).toBe(true);
  });

  it('env vars match .env.example', () => {
    for (const key of envKeys) {
      expect(readme.includes(key), `README missing env var ${key}`).toBe(true);
    }
  });

  it('USE_MOCK_PAYMENTS', () => {
    expect(readme).toContain('USE_MOCK_PAYMENTS=true');
    expect(readme.toLowerCase()).toMatch(/local.?dev|local development/);
  });

  it('register-commands', () => {
    expect(readme).toContain('npm run register-commands');
  });

  it('points to docs/DEPLOY.md', () => {
    expect(readme).toContain('docs/DEPLOY.md');
  });
});
