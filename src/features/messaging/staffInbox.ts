import type { StayThread } from './stayMessagingService';
import { normalizeApartmentUnit } from '@/lib/guestAccessStorage';

export interface ApartmentInbox {
  unit: string;
  threads: StayThread[];
  unreadCount: number;
  latest: StayThread;
  activeCount: number;
}

// QR scans create device sessions, not conversations. Only actual messages
// belong in the inbox; never use an empty device as an implicit reply target.
export function hasMessages(thread: StayThread): boolean {
  return Boolean(thread.last_at && thread.last_message?.trim());
}

export function inboxUnit(thread: StayThread): string {
  const label = thread.apartment_ref.split(' - ')[0].trim();
  return normalizeApartmentUnit(label) || label || 'Unknown apartment';
}

const recency = (a: StayThread, b: StayThread) =>
  Date.parse(b.last_at || '') - Date.parse(a.last_at || '') || a.reservation_ref.localeCompare(b.reservation_ref);

export function groupStaffInbox(threads: StayThread[], search = ''): ApartmentInbox[] {
  const groups = new Map<string, StayThread[]>();
  for (const thread of threads) {
    if (!hasMessages(thread)) continue;
    const unit = inboxUnit(thread);
    const group = groups.get(unit);
    if (group) group.push(thread);
    else groups.set(unit, [thread]);
  }
  const query = search.trim().toLowerCase();
  return [...groups.entries()].filter(([unit, rows]) =>
    !query || ('apartment ' + unit).toLowerCase().includes(query) ||
    rows.some(t => [t.apartment_ref, t.guest_name, t.last_message || ''].some(v => v.toLowerCase().includes(query)))
  ).map(([unit, rows]) => {
    const latest = [...rows].sort(recency)[0];
    return {
      unit,
      threads: [...rows].sort((a,b) => Number(b.active)-Number(a.active) || Number(b.unread_count>0)-Number(a.unread_count>0) || recency(a,b)),
      unreadCount: rows.reduce((sum, t) => sum + t.unread_count, 0),
      latest,
      activeCount: rows.filter(t => t.active).length,
    };
  }).sort((a,b) =>
    Number(b.unreadCount>0)-Number(a.unreadCount>0) || Number(b.activeCount>0)-Number(a.activeCount>0) || recency(a.latest,b.latest)
  );
}
