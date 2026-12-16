/** The game's "now": real time, or `?time=HH:MM` today (same convention as the sky). */
function pinnedTime(): Date | null {
  try {
    const t = new URLSearchParams(window.location.search).get('time');
    const m = t && /^(\d{1,2})(?::(\d{2}))?$/.exec(t);
    if (!m) return null;
    const d = new Date();
    d.setHours(Number(m[1]), Number(m[2] ?? 0), 0, 0);
    return d;
  } catch {
    return null;
  }
}

const pinned = pinnedTime();

export function gameNow(): Date {
  return pinned ?? new Date();
}
