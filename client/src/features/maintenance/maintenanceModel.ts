// Public configuration only. No business data or credentials belong in this document.
export const MAINTENANCE_PATH = ['appConfig', 'maintenance'] as const;
export type MaintenanceConfig = {
  mode: 'off' | 'scheduled' | 'active';
  startsAtMs: number | null;
  expectedEndAtMs: number | null;
  message: string;
};
export type MaintenancePhase = 'off' | 'scheduled' | 'active';

function timestampMs(value: unknown): number | null {
  if (!value || typeof value !== 'object' || !('toMillis' in value) || typeof value.toMillis !== 'function') return null;
  try {
    const ms: unknown = value.toMillis();
    return typeof ms === 'number' && Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : null;
  } catch {
    return null;
  }
}

export function parseMaintenance(data: unknown): MaintenanceConfig | null {
  // A missing document (confirmed by the server) means normal operation.
  if (data === undefined) return {mode: 'off', startsAtMs: null, expectedEndAtMs: null, message: ''};
  if (!data || typeof data !== 'object' || !('mode' in data)) return null;
  const raw = data as Record<string, unknown>;
  const mode = raw.mode;
  if (mode !== 'off' && mode !== 'scheduled' && mode !== 'active') return null;
  if (mode === 'off') return {mode, startsAtMs: null, expectedEndAtMs: null, message: ''};
  const startsAtMs = timestampMs(raw.startsAt);
  if (mode === 'scheduled' && startsAtMs === null) return null;
  const expected = timestampMs(raw.expectedEndAt);
  const expectedEndAtMs = expected !== null && (startsAtMs === null || expected > startsAtMs) ? expected : null;
  const message = typeof raw.message === 'string' ? raw.message.trim().slice(0, 500) : '';
  return {mode, startsAtMs, expectedEndAtMs, message};
}

export function maintenancePhase(config: MaintenanceConfig, now: number, alreadyLocked = false): MaintenancePhase {
  if (config.mode === 'off') return 'off';
  // Once this session entered maintenance, a clock correction must not reopen it.
  if (alreadyLocked) return 'active';
  if (config.mode === 'active') return 'active';
  if (config.mode === 'scheduled') return now >= config.startsAtMs! ? 'active' : 'scheduled';
  return 'off';
}

// The end time is informational. Only the IT operator changes mode back to off.
export function nextMaintenanceCheck(config: MaintenanceConfig | null, now: number): number | null {
  if (!config || config.mode !== 'scheduled' || config.startsAtMs === null || config.startsAtMs <= now) return null;
  // Also check periodically for device clock corrections; normal/off mode has no polling.
  return Math.min(config.startsAtMs - now, 30_000);
}

export function formatMaintenanceTime(ms: number): string {
  const f = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    day: '2-digit', month: '2-digit', year: 'numeric',
  });
  const parts = Object.fromEntries(f.formatToParts(ms).map(p => [p.type, p.value]));
  return `${parts.hour}:${parts.minute} · ${parts.day}/${parts.month}/${parts.year}`;
}

export function verifiedMaintenanceAdmin(session: {user: unknown; serverVerified?: boolean; loading: boolean; profile: {status: string; roleIds?: string[]} | null}): boolean {
  return !!session.user && !session.loading && session.serverVerified === true &&
    session.profile?.status === 'active' && session.profile.roleIds?.includes('admin') === true;
}
