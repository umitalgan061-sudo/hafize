import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { backupHealthRows } from './runtime-intelligence-display.ts';

describe('platform panel backup section', () => {
  const source = readFileSync(new URL('./platform-panel.ts', import.meta.url), 'utf8');
  it('names the Render GitHub backup settings instead of an outdated .env hint', () => {
    expect(source).toContain('HAFIZE_BACKUP_GITHUB_REPO');
    expect(source).toContain('HAFIZE_BACKUP_GITHUB_TOKEN');
    expect(source).not.toContain('.env dosyasına');
    expect(source).toContain('backupHealthRows(data.health)');
  });
  it('shows the last successful backup and the GitHub copy state', () => {
    const rows = backupHealthRows({ lastUploadAt: '2026-12-15T16:26:07Z', lastSuccessAt: '2026-12-15T16:26:07Z', replicas: [{ kind: 'github', state: 'ok', at: '2026-12-15T16:26:07Z' }] });
    expect(rows.map((row) => row.label)).toEqual(['Son yedek yüklemesi', 'Son başarılı yedek', 'GitHub yedeği']);
    expect(rows[2].value.startsWith('Çalışıyor')).toBe(true);
  });
});
