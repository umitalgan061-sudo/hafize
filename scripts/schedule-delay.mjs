// Reports how late a GitHub scheduled run started. GitHub can delay or drop
// scheduled runs under load, so a "04:00" run may really start hours later;
// this records the real start instead of assuming the planned time.
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const LATE_WARNING_MINUTES = 60;

/** Minutes since the most recent slot of a "M H * * *" cron (H may be '*' or a list), or null. */
export function lateMinutes(cron, now = new Date()) {
  const [minute, hour, ...rest] = String(cron || '').trim().split(/\s+/);
  if (!/^\d{1,2}$/.test(minute || '') || Number(minute) > 59 || rest.length !== 3 || rest.some((field) => field !== '*')) return null;
  const hours = hour === '*' ? Array.from({ length: 24 }, (_, i) => i) : String(hour).split(',').map((value) => (/^\d{1,2}$/.test(value) ? Number(value) : NaN));
  if (!hours.length || hours.some((value) => !Number.isInteger(value) || value > 23)) return null;
  let latest = null;
  for (const day of [0, -1]) {
    for (const h of hours) {
      const slot = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + day, h, Number(minute));
      if (slot <= now.getTime() && (latest === null || slot > latest)) latest = slot;
    }
  }
  return latest === null ? null : Math.floor((now.getTime() - latest) / 60_000);
}

export function delayLine(cron, now = new Date()) {
  const late = lateMinutes(cron, now);
  const started = now.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  if (late === null) return { late, line: `Zamanlanmış çalışma ${started} başladı; plan (${cron || 'yok'}) okunamadı.` };
  return { late, line: `Zamanlanmış çalışma ${started} başladı; planlanan zamandan en az ${late} dakika sonra (plan: ${cron}).` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { late, line } = delayLine(process.argv[2]);
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
  if (late !== null && late > LATE_WARNING_MINUTES) console.log(`::warning title=Gecikmeli zamanlama::GitHub bu zamanlanmış çalışmayı ${late} dakika geç başlattı.`);
}
