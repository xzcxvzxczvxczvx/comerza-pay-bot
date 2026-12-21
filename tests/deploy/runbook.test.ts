import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';

const RUNBOOK_PATH = resolve(process.cwd(), 'docs/DEPLOY.md');

const EXPECTED_SECTIONS = [
  'prerequisites',
  'install node 24',
  'create service user and directories',
  'clone and build',
  'configure secrets',
  'register slash commands',
  'install and start the service',
  'verify',
  'day-2: redeploy',
  'day-2: logs',
  'troubleshooting',
];

let body = '';

beforeAll(() => {
  if (existsSync(RUNBOOK_PATH)) {
    body = readFileSync(RUNBOOK_PATH, 'utf8');
  }
});

describe('docs/DEPLOY.md runbook', () => {
  it('exists', () => {
    expect(existsSync(RUNBOOK_PATH)).toBe(true);
  });

  it('section order', () => {
    const headings = body
      .split('\n')
      .filter(l => l.startsWith('## '))
      .map(l => l.replace(/^## (?:\d+\.\s*)?/, '').toLowerCase());

    let idx = 0;
    for (const section of EXPECTED_SECTIONS) {
      const found = headings.slice(idx).findIndex(h => h.startsWith(section));
      expect(found, `Section "${section}" not found in order`).toBeGreaterThanOrEqual(0);
      idx += found + 1;
    }
  });

  it('ARM apt packages', () => {
    expect(body.includes('build-essential') && body.includes('python3')).toBe(true);
  });

  it('npm ci appears', () => {
    expect(body).toContain('npm ci');
  });

  it('useradd --system appears', () => {
    expect(body).toContain('useradd --system');
  });

  it('EnvironmentFile + chmod 0640', () => {
    expect(body).toContain('EnvironmentFile=/etc/comerza-bot.env');
    expect(body).toContain('chmod 0640');
  });

  it('systemctl enable --now comerza-bot', () => {
    expect(body).toContain('systemctl enable --now comerza-bot');
  });

  it('journalctl -u comerza-bot', () => {
    expect(body).toContain('journalctl -u comerza-bot');
  });

  it('reboot survival', () => {
    expect(body).toContain('sudo reboot');
  });

  it('setup_24.x', () => {
    expect(body).toContain('setup_24.x');
  });
});
