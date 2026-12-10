import type { DsbEntry, LessonSlot } from './dsbTypes';

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';

export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  primary?: boolean;
  accessRole?: string;
  timeZone?: string;
}

export interface GoogleCalendarEventItem {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  extendedProperties?: {
    private?: Record<string, string>;
  };
}

export interface PlannedGoogleEvent {
  dsbEventKey: string;
  summary: string;
  description: string;
  location?: string;
  startDateTime: string;
  endDateTime: string;
}

async function gcalFetch<T>(
  path: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${CALENDAR_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Google Calendar Fehler (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
    } catch {
      // Ignore parse error
    }
    throw new Error(message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export async function listGoogleCalendars(
  accessToken: string,
): Promise<GoogleCalendarSummary[]> {
  const data = await gcalFetch<{ items?: GoogleCalendarSummary[] }>(
    '/users/me/calendarList?minAccessRole=writer',
    accessToken,
  );
  return (data.items ?? []).sort((a, b) => {
    if (a.primary && !b.primary) return -1;
    if (!a.primary && b.primary) return 1;
    return (a.summary || '').localeCompare(b.summary || '', 'de');
  });
}

export async function createGoogleCalendar(
  accessToken: string,
  summary: string,
): Promise<GoogleCalendarSummary> {
  return gcalFetch<GoogleCalendarSummary>('/calendars', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      summary,
      description: 'Automatisch synchronisierter DSB-Vertretungsplan',
      timeZone: 'Europe/Berlin',
    }),
  });
}

export async function listUpcomingCalendarEvents(
  accessToken: string,
  calendarId: string,
): Promise<GoogleCalendarEventItem[]> {
  const timeMin = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const params = new URLSearchParams({
    timeMin,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '40',
  });
  const data = await gcalFetch<{ items?: GoogleCalendarEventItem[] }>(
    `/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
    accessToken,
  );
  return data.items ?? [];
}

export async function listSyncedDsbEvents(
  accessToken: string,
  calendarId: string,
): Promise<GoogleCalendarEventItem[]> {
  const params = new URLSearchParams({
    privateExtendedProperty: 'dsbSyncSource=dsb-kalender-sync',
    maxResults: '250',
  });
  const data = await gcalFetch<{ items?: GoogleCalendarEventItem[] }>(
    `/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
    accessToken,
  );
  return data.items ?? [];
}

export function buildPlannedGoogleEvents(
  entries: DsbEntry[],
  klasse: string,
  mode: 'all' | 'entfall',
  slots: LessonSlot[],
): PlannedGoogleEvent[] {
  const slotMap = new Map<number, LessonSlot>();
  for (const s of slots) {
    slotMap.set(s.period, s);
  }

  const filtered = entries.filter((entry) => {
    const matchesClass =
      !klasse ||
      klasse === 'ALLE' ||
      entry.klasse.toLowerCase().includes(klasse.toLowerCase());
    const matchesMode =
      mode !== 'entfall' ||
      entry.kind === 'entfall' ||
      entry.kind === 'abwesend';
    return matchesClass && matchesMode;
  });

  const usedKeys = new Set<string>();
  const planned: PlannedGoogleEvent[] = [];

  for (const entry of filtered) {
    const startTime = slotMap.get(entry.startPeriod)?.start ?? entry.startTime;
    const endTime = slotMap.get(entry.endPeriod)?.end ?? entry.endTime;

    const subjectLabel =
      entry.originalSubject && entry.originalSubject !== '---'
        ? entry.originalSubject
        : entry.newSubject || 'Unterricht';

    let summary: string;
    if (entry.kind === 'abwesend') {
      summary = `KLASSE ABWESEND / ENTFALL (${entry.periodRaw}. Std)`;
    } else if (entry.kind === 'entfall') {
      summary = `ENTFALL: ${subjectLabel} (${entry.periodRaw}. Std)`;
    } else {
      const sub =
        entry.substituteTeacher && entry.substituteTeacher !== '---'
          ? ` (${entry.substituteTeacher})`
          : '';
      const newSubj =
        entry.newSubject &&
        entry.newSubject !== '---' &&
        entry.newSubject !== entry.originalSubject
          ? ` → ${entry.newSubject}`
          : '';
      summary = `VERTRETUNG${sub}: ${subjectLabel}${newSubj} (${entry.periodRaw}. Std)`;
    }

    const roomChange =
      entry.newRoom && entry.newRoom !== '---'
        ? entry.originalRoom &&
          entry.originalRoom !== '---' &&
          entry.originalRoom !== entry.newRoom
          ? `${entry.originalRoom} -> ${entry.newRoom}`
          : entry.newRoom
        : entry.originalRoom || '---';

    const descLines = [
      `Klasse: ${entry.klasse}`,
      `Stunde: ${entry.periodRaw} (${startTime}-${endTime})`,
      `Vertreter: ${entry.substituteTeacher || '---'}`,
      `Fach: ${entry.originalSubject || '---'} -> ${entry.newSubject || '---'}`,
      `Raum: ${roomChange}`,
    ];
    if (entry.note) {
      descLines.push(`Hinweis: ${entry.note}`);
    }

    const rawKey = `${entry.dateIso}-${entry.klasse}-${entry.periodRaw}-${subjectLabel}-${entry.kind}`
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-');
    let dsbEventKey = rawKey;
    let idx = 2;
    while (usedKeys.has(dsbEventKey)) {
      dsbEventKey = `${rawKey}-${idx}`;
      idx += 1;
    }
    usedKeys.add(dsbEventKey);

    planned.push({
      dsbEventKey,
      summary,
      description: descLines.join('\n'),
      location:
        entry.newRoom && entry.newRoom !== '---' ? entry.newRoom : undefined,
      startDateTime: `${entry.dateIso}T${startTime}:00`,
      endDateTime: `${entry.dateIso}T${endTime}:00`,
    });
  }

  return planned;
}

export async function syncEventsToGoogleCalendar(
  accessToken: string,
  calendarId: string,
  plannedEvents: PlannedGoogleEvent[],
): Promise<{ created: number; updated: number; unchanged: number }> {
  const existing = await listSyncedDsbEvents(accessToken, calendarId);
  const existingByKey = new Map<string, GoogleCalendarEventItem>();
  for (const ev of existing) {
    const key = ev.extendedProperties?.private?.dsbEventKey;
    if (key) existingByKey.set(key, ev);
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (const ev of plannedEvents) {
    const payload = {
      summary: ev.summary,
      description: ev.description,
      location: ev.location ?? '',
      start: {
        dateTime: ev.startDateTime,
        timeZone: 'Europe/Berlin',
      },
      end: {
        dateTime: ev.endDateTime,
        timeZone: 'Europe/Berlin',
      },
      transparency: 'transparent',
      extendedProperties: {
        private: {
          dsbSyncSource: 'dsb-kalender-sync',
          dsbEventKey: ev.dsbEventKey,
        },
      },
    };

    const match = existingByKey.get(ev.dsbEventKey);
    if (match) {
      const sameSummary = (match.summary ?? '') === ev.summary;
      const sameDesc = (match.description ?? '') === ev.description;
      const sameLoc = (match.location ?? '') === (ev.location ?? '');
      if (sameSummary && sameDesc && sameLoc) {
        unchanged += 1;
        continue;
      }
      await gcalFetch(
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(match.id)}`,
        accessToken,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      );
      updated += 1;
    } else {
      await gcalFetch(
        `/calendars/${encodeURIComponent(calendarId)}/events`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      created += 1;
    }
  }

  return { created, updated, unchanged };
}

export async function deleteSyncedDsbEvents(
  accessToken: string,
  calendarId: string,
  eventsToDelete: GoogleCalendarEventItem[],
): Promise<number> {
  let deleted = 0;
  for (const ev of eventsToDelete) {
    await gcalFetch(
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(ev.id)}`,
      accessToken,
      { method: 'DELETE' },
    );
    deleted += 1;
  }
  return deleted;
}
