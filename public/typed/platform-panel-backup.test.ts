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

describe('admin centre: older-copy reconciliation', () => {
  it('says the comparison has not run yet and that nothing is held', () => {
    const rows = backupHealthRows({ reconcile: { held: {}, heldTotal: 0, last: null } });
    expect(rows.slice(1)).toEqual([
      { label: 'Eski kopya karşılaştırması', value: 'Henüz çalışmadı; Upstash okunabilir olunca kendiliğinden çalışır' },
      { label: 'Bekletilen kayıtlar', value: 'Yok' }
    ]);
  });
  it('shows counts per kind and held totals, never text', () => {
    const rows = backupHealthRows({ reconcile: { heldTotal: 3, held: { memory: { recoverable: 1, unverified: 1, newer: 0 }, rule: { recoverable: 0, unverified: 1, newer: 0 } }, last: { at: '2027-01-01T09:00:00Z', source: 'upstash', snapshot: 'x', snapshotCreatedAt: '2026-12-10T09:00:00Z', kinds: { memory: { compared: 5, present: 2, deleted: 1, recoverable: 1, unverified: 1 }, rule: { compared: 1, unverified: 1 } }, deletionMarks: { marked: 0, keptLocal: 1 } } } });
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(byLabel['Eski kopya karşılaştırması']).toContain('Upstash');
    expect(byLabel.Notlar).toBe('karşılaştırılan 5 · zaten var 2 · tekrar 0 · silinmiş, geri yüklenmedi 1 · bekletilen 2');
    expect(byLabel['Kurallar ve zamanlanmış görevler']).toContain('bekletilen 1');
    expect(byLabel['Eski kopyadaki silme işaretleri']).toContain('etkin 1 kayıt korundu');
    expect(byLabel['Bekletilen kayıtlar']).toBe('güvenle kurtarılabilir 1 · silinip silinmediği doğrulanamayan 2 · etkin kayıttan daha yeni 0 (hiçbiri kendiliğinden geri yüklenmez)');
  });
  it('lets the owner recover or let go of each held record with a confirmation', () => {
    const source = readFileSync(new URL('./platform-panel.ts', import.meta.url), 'utf8');
    expect(source).toContain("'/api/backup/held'");
    expect(source).toContain('askConfirm(question');
  });
});
