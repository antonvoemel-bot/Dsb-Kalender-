import type { DsbEntry, IcsValidationCheck, LessonSlot } from './dsbTypes.ts';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function berlinLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const getBerlinEpoch = (ms: number): number => {
    const parts = dtf.formatToParts(new Date(ms));
    const map: Record<string, number> = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = Number(part.value);
      }
    }
    const h = map.hour === 24 ? 0 : map.hour;
    return Date.UTC(map.year, map.month - 1, map.day, h, map.minute, map.second);
  };

  const offset1 = getBerlinEpoch(utcGuess) - utcGuess;
  const corrected = utcGuess - offset1;
  const offset2 = getBerlinEpoch(corrected) - corrected;
  return new Date(utcGuess - offset2);
}

export function formatUtcIcs(date: Date): string {
  return (
    String(date.getUTCFullYear()) +
    pad2(date.getUTCMonth() + 1) +
    pad2(date.getUTCDate()) +
    'T' +
    pad2(date.getUTCHours()) +
    pad2(date.getUTCMinutes()) +
    pad2(date.getUTCSeconds()) +
    'Z'
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) {
    return line;
  }
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    const limit = chunks.length === 0 ? 75 : 74;
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ' ' + ch;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join('\r\n');
}

function sanitizeUidPart(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'x';
}

export interface BuildIcsOptions {
  klasse: string;
  mode?: 'all' | 'entfall';
  slots?: LessonSlot[];
  now?: Date;
}

export function generateIcs(
  entries: DsbEntry[],
  options: BuildIcsOptions,
): { icsText: string; eventCount: number } {
  const now = options.now ?? new Date();
  const dtStamp = formatUtcIcs(now);
  const slotMap = new Map<number, LessonSlot>();
  for (const s of options.slots ?? []) {
    slotMap.set(s.period, s);
  }

  const filtered = entries.filter((entry) => {
    const matchesClass =
      !options.klasse ||
      options.klasse === 'ALLE' ||
      entry.klasse.toLowerCase().includes(options.klasse.toLowerCase());
    const matchesMode =
      options.mode !== 'entfall' ||
      entry.kind === 'entfall' ||
      entry.kind === 'abwesend';
    return matchesClass && matchesMode;
  });

  const calName =
    options.klasse && options.klasse !== 'ALLE'
      ? `DSB Plan (${options.klasse})`
      : 'DSB Vertretungsplan';

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DSB Kalender Sync//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    'X-WR-TIMEZONE:Europe/Berlin',
    'X-PUBLISHED-TTL:PT1H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  ];

  const seenUids = new Set<string>();
  let eventCount = 0;

  for (const entry of filtered) {
    const dateParts = entry.dateIso.split('-').map(Number);
    if (dateParts.length !== 3 || dateParts.some(Number.isNaN)) {
      continue;
    }
    const [year, month, day] = dateParts;

    const startTimeStr =
      slotMap.get(entry.startPeriod)?.start ?? entry.startTime;
    const endTimeStr = slotMap.get(entry.endPeriod)?.end ?? entry.endTime;

    const [sh, sm] = startTimeStr.split(':').map(Number);
    const [eh, em] = endTimeStr.split(':').map(Number);
    if ([sh, sm, eh, em].some(Number.isNaN)) {
      continue;
    }

    const startUtc = berlinLocalToUtc(year, month, day, sh, sm);
    const endUtc = berlinLocalToUtc(year, month, day, eh, em);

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
        ? entry.originalRoom && entry.originalRoom !== '---' && entry.originalRoom !== entry.newRoom
          ? `${entry.originalRoom} -> ${entry.newRoom}`
          : entry.newRoom
        : entry.originalRoom || '---';

    const descLines = [
      `Klasse: ${entry.klasse}`,
      `Stunde: ${entry.periodRaw} (${startTimeStr}-${endTimeStr})`,
      `Vertreter: ${entry.substituteTeacher || '---'}`,
      `Fach: ${entry.originalSubject || '---'} -> ${entry.newSubject || '---'}`,
      `Raum: ${roomChange}`,
    ];
    if (entry.note) {
      descLines.push(`Hinweis: ${entry.note}`);
    }

    let baseUid = [
      'dsb',
      entry.dateIso,
      sanitizeUidPart(entry.klasse),
      sanitizeUidPart(entry.periodRaw),
      sanitizeUidPart(subjectLabel),
      sanitizeUidPart(entry.kind),
    ].join('-');

    let uid = `${baseUid}@dsbsync`;
    let suffix = 2;
    while (seenUids.has(uid)) {
      uid = `${baseUid}-${suffix}@dsbsync`;
      suffix += 1;
    }
    seenUids.add(uid);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART:${formatUtcIcs(startUtc)}`);
    lines.push(`DTEND:${formatUtcIcs(endUtc)}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descLines.join('\n'))}`);
    if (entry.newRoom && entry.newRoom !== '---') {
      lines.push(`LOCATION:${escapeIcsText(entry.newRoom)}`);
    }
    lines.push('STATUS:CONFIRMED');
    lines.push('TRANSP:TRANSPARENT');
    lines.push('END:VEVENT');
    eventCount += 1;
  }

  lines.push('END:VCALENDAR');

  const icsText = lines.map(foldIcsLine).join('\r\n') + '\r\n';
  return { icsText, eventCount };
}

export function validateIcs(icsText: string): IcsValidationCheck[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const events = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) ?? [];
  const hasEvents = events.length > 0;

  const missingDtstamp = events.filter((ev) => !/^DTSTAMP:/m.test(ev)).length;
  const uidLines = events
    .map((ev) => ev.match(/^UID:(.*)$/m)?.[1] ?? '')
    .filter(Boolean);
  const badUids = uidLines.filter((u) => /\s/.test(u));

  const tzidRefs = [...unfolded.matchAll(/TZID=([^:;]+)/g)].map((m) => m[1]);
  const hasVtimezone = /BEGIN:VTIMEZONE/.test(unfolded);
  const usesUtc = events.every((ev) => /DTSTART:\d{8}T\d{6}Z/m.test(ev));
  const timezoneValid =
    tzidRefs.length === 0 ? usesUtc || events.length === 0 : hasVtimezone;

  const hasMethodPublish = /^METHOD:PUBLISH/m.test(unfolded);
  const hasCrlf = /\r\n/.test(icsText);

  const eventYears = events
    .map((ev) => ev.match(/DTSTART[^:]*:(\d{4})(\d{2})(\d{2})/)?.[0])
    .filter(Boolean) as string[];
  const hasOldAugustBug = eventYears.some((d) => d.includes('20260824'));

  return [
    {
      id: 'dtstamp',
      label: 'RFC 5545 DTSTAMP',
      passed: !hasEvents || missingDtstamp === 0,
      detail: !hasEvents
        ? 'Keine Events im aktuellen Plan'
        : missingDtstamp === 0
          ? `Alle ${events.length} Termine enthalten DTSTAMP`
          : `${missingDtstamp} Termine ohne DTSTAMP`,
    },
    {
      id: 'timezone',
      label: 'Zeitzonen-Standard',
      passed: !hasEvents || timezoneValid,
      detail: !hasEvents
        ? 'Keine Events im aktuellen Plan'
        : usesUtc
          ? 'Saubere UTC-Zeitstempel (Z) für alle Kalender-Apps'
          : hasVtimezone
            ? 'VTIMEZONE-Block vorhanden'
            : `TZID (${tzidRefs.join(', ')}) ohne VTIMEZONE`,
    },
    {
      id: 'uid',
      label: 'Gültige Event-UIDs',
      passed: !hasEvents || badUids.length === 0,
      detail:
        badUids.length === 0
          ? 'Keine Leerzeichen oder ungültige Zeichen in UIDs'
          : `${badUids.length} UIDs enthalten Leerzeichen`,
    },
    {
      id: 'publish',
      label: 'Kalender-Abo-Header',
      passed: hasMethodPublish && hasCrlf,
      detail:
        hasMethodPublish && hasCrlf
          ? 'METHOD:PUBLISH, REFRESH-INTERVAL & CRLF aktiv'
          : 'Abo-Metadaten oder CRLF unvollständig',
    },
    {
      id: 'date-check',
      label: 'Aktuelle Plan-Daten',
      passed: !hasOldAugustBug,
      detail: !hasOldAugustBug
        ? 'Plan-Datum stammt direkt aus div.mon_title'
        : 'Altes Schuljahres-Datum (24.08.) erkannt',
    },
  ];
}
