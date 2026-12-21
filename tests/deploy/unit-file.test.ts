import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const SERVICE_PATH = resolve(process.cwd(), 'deploy/comerza-bot.service');

function parseIni(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || /^\[.*\]$/.test(line)) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const value = line.slice(eqIdx + 1).trim();
    result[key] = value;
  }
  return result;
}

describe('comerza-bot.service unit file', () => {
  it('exists at deploy/comerza-bot.service', () => {
    expect(existsSync(SERVICE_PATH)).toBe(true);
  });

  it('declares the locked directives', () => {
    const ini = parseIni(readFileSync(SERVICE_PATH, 'utf8'));
    expect(ini['User']).toBe('comerza');
    expect(ini['Group']).toBe('comerza');
    expect(ini['WorkingDirectory']).toBe('/opt/comerza-bot');
    expect(ini['EnvironmentFile']).toBe('/etc/comerza-bot.env');
    expect(ini['ExecStart']).toBe('/usr/bin/node /opt/comerza-bot/dist/index.js');
    expect(ini['Restart']).toBe('always');
    expect(ini['RestartSec']).toBe('5');
    expect(ini['Type']).toBe('simple');
    expect(ini['NoNewPrivileges']).toBe('true');
    expect(ini['PrivateTmp']).toBe('true');
    expect(ini['WantedBy']).toBe('multi-user.target');
    expect(ini['After']).toBe('network-online.target');
    expect(ini['Wants']).toBe('network-online.target');
  });

  it('sets EnvironmentFile to /etc/comerza-bot.env', () => {
    const ini = parseIni(readFileSync(SERVICE_PATH, 'utf8'));
    expect(ini['EnvironmentFile']).toBe('/etc/comerza-bot.env');
  });
});
