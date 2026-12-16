export function computeCountdownParts(
  targetTimeStr?: string | null,
  nowMs: number = Date.now()
): { hours: number; minutes: number; seconds: number } {
  try {
    const raw = (targetTimeStr || '18:00:00').trim();
    const now = new Date(nowMs);
    let target = new Date(nowMs);

    if (/^\d{4}-\d{2}-\d{2}/.test(raw) && !Number.isNaN(Date.parse(raw))) {
      target = new Date(raw);
    } else if (raw.includes(':')) {
      const parts = raw.split(':').map((p) => parseInt(p, 10));
      const h = !Number.isNaN(parts[0]) && parts[0] >= 0 && parts[0] <= 23 ? parts[0] : 18;
      const m = !Number.isNaN(parts[1]) && parts[1] >= 0 && parts[1] <= 59 ? parts[1] : 0;
      const s = !Number.isNaN(parts[2]) && parts[2] >= 0 && parts[2] <= 59 ? parts[2] : 0;
      target.setHours(h, m, s, 0);
      if (target.getTime() < now.getTime()) {
        target.setDate(target.getDate() + 1);
      }
    } else if (!Number.isNaN(Date.parse(raw))) {
      target = new Date(raw);
    }

    const diff = Math.max(0, target.getTime() - now.getTime());
    return {
      hours: Math.floor(diff / (1000 * 60 * 60)),
      minutes: Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)),
      seconds: Math.floor((diff % (1000 * 60)) / 1000),
    };
  } catch {
    return { hours: 0, minutes: 0, seconds: 0 };
  }
}
