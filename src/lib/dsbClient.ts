import crypto from 'node:crypto';
import zlib from 'node:zlib';
import * as cheerio from 'cheerio';
import {
  DEFAULT_LESSON_SLOTS,
  type DsbDayMeta,
  type DsbEntry,
  type DsbPlanResponse,
  type LessonSlot,
  type SubstitutionKind,
} from './dsbTypes.ts';

const DSB_API_URL = 'https://app.dsbcontrol.de/JsonHandler.ashx/GetData';

export function isAllowedDsbUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'dsbmobile.de' ||
      host.endsWith('.dsbmobile.de') ||
      host === 'dsbcontrol.de' ||
      host.endsWith('.dsbcontrol.de')
    );
  } catch {
    return false;
  }
}

function collectHtmUrls(node: unknown, out: Set<string>): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectHtmUrls(item, out);
    return;
  }
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;
    if (typeof record.Detail === 'string') {
      const url = record.Detail;
      if (
        url.endsWith('.htm') &&
        !url.endsWith('.html') &&
        !url.toLowerCase().endsWith('news.htm') &&
        isAllowedDsbUrl(url)
      ) {
        out.add(url);
      }
    }
    for (const val of Object.values(record)) {
      collectHtmUrls(val, out);
    }
  }
}

function decodeHtmlBuffer(buf: ArrayBuffer): string {
  const ascii = Buffer.from(buf).toString('latin1');
  const charsetMatch = ascii.match(/charset=["']?([a-zA-Z0-9_-]+)/i);
  const charset = charsetMatch?.[1]?.toLowerCase() ?? 'iso-8859-1';
  if (charset.includes('utf-8') || charset.includes('utf8')) {
    return new TextDecoder('utf-8').decode(buf);
  }
  return new TextDecoder('windows-1252').decode(buf);
}

function cleanText(raw: string): string {
  return raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractDateFromPage($: cheerio.CheerioAPI): {
  dateIso: string;
  dateLabel: string;
  weekday: string;
} | null {
  const titleText = cleanText($('div.mon_title').first().text());
  const candidates: string[] = [];
  if (titleText) candidates.push(titleText);

  const bodyLines = $('body')
    .text()
    .split(/\r?\n/)
    .map((l) => cleanText(l))
    .filter(
      (l) =>
        l &&
        !l.toLowerCase().includes('gültig ab') &&
        !l.toLowerCase().includes('stand:'),
    );
  candidates.push(...bodyLines.slice(0, 12));

  for (const text of candidates) {
    const match = text.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+([A-Za-zäöüÄÖÜß]+))?/);
    if (match) {
      const day = Number(match[1]);
      const month = Number(match[2]);
      const year = Number(match[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const dd = String(day).padStart(2, '0');
        const mm = String(month).padStart(2, '0');
        return {
          dateIso: `${year}-${mm}-${dd}`,
          dateLabel: `${dd}.${mm}.${year}`,
          weekday: match[4] ?? '',
        };
      }
    }
  }
  return null;
}

function parsePeriods(periodRaw: string): number[] {
  const matches = periodRaw.match(/\d+/g);
  if (!matches) return [];
  return matches.map(Number).filter((n) => n >= 1 && n <= 14);
}

export async function fetchDsbPlans(
  username: string,
  password: string,
  lessonSlots: LessonSlot[] = DEFAULT_LESSON_SLOTS,
): Promise<DsbPlanResponse> {
  const nowIso = new Date().toISOString();
  const payload = {
    UserId: username,
    UserPw: password,
    AppVersion: '2.5.9',
    Language: 'de',
    OsVersion: '28 8.0',
    AppId: crypto.randomUUID(),
    Device: 'SM-G930F',
    BundleId: 'de.heinekingmedia.dsbmobile',
    Date: nowIso,
    LastUpdate: nowIso,
  };

  const compressed = zlib
    .gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'))
    .toString('base64');

  const apiRes = await fetch(DSB_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ req: { Data: compressed, DataType: 1 } }),
    signal: AbortSignal.timeout(12000),
  });

  if (!apiRes.ok) {
    throw new Error(`DSBmobile API antwortete mit Status ${apiRes.status}`);
  }

  const rawJson = (await apiRes.json()) as { d?: string };
  if (!rawJson.d) {
    throw new Error('Ungültige Antwort von DSBmobile');
  }

  const decompressed = zlib
    .gunzipSync(Buffer.from(rawJson.d, 'base64'))
    .toString('utf8');
  const dsbData = JSON.parse(decompressed) as {
    Resultcode?: number;
    ResultStatusInfo?: string;
    ResultMenuItems?: unknown;
  };

  if (dsbData.Resultcode !== 0) {
    throw new Error(
      dsbData.ResultStatusInfo || 'DSB-Anmeldung fehlgeschlagen (Zugangsdaten prüfen)',
    );
  }

  const htmUrls = new Set<string>();
  collectHtmUrls(dsbData.ResultMenuItems, htmUrls);

  if (htmUrls.size === 0) {
    throw new Error('Keine Vertretungsplan-Seiten im DSB-Konto gefunden');
  }

  const slotMap = new Map<number, LessonSlot>();
  for (const s of lessonSlots) {
    slotMap.set(s.period, s);
  }

  const dayMap = new Map<string, DsbDayMeta>();
  const classSet = new Set<string>();
  const entries: DsbEntry[] = [];
  let schoolName = 'DSBmobile Schule';

  const pageResults = await Promise.all(
    [...htmUrls].map(async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) {
        throw new Error(`Fehler beim Laden der Plan-Seite (${res.status})`);
      }
      const buf = await res.arrayBuffer();
      return { url, html: decodeHtmlBuffer(buf) };
    }),
  );

  for (const { url, html } of pageResults) {
    const $ = cheerio.load(html);
    const dateInfo = extractDateFromPage($);
    if (!dateInfo) continue;

    const headText = cleanText($('table.mon_head').first().text());
    const schoolSpan = cleanText($('table.mon_head span').first().text());
    if (schoolSpan) {
      schoolName = schoolSpan;
    } else if (headText) {
      const untisMatch = headText.match(/Untis\s+\d+\s+([^\n]+)/i);
      if (untisMatch) schoolName = untisMatch[1].split('Stundenplan')[0].trim();
    }

    const updatedMatch = headText.match(/Stand:\s*([0-9.: ]+)/i);
    const updatedAtLabel = updatedMatch?.[1]?.trim() ?? '';

    const dayMeta: DsbDayMeta = dayMap.get(dateInfo.dateIso) ?? {
      dateIso: dateInfo.dateIso,
      dateLabel: dateInfo.dateLabel,
      weekday: dateInfo.weekday,
      schoolHeader: headText,
      updatedAtLabel,
      blockedRooms: '',
      absentClasses: '',
      dailyNews: [],
      pageUrls: [],
    };
    dayMeta.pageUrls.push(url);
    if (!dayMeta.updatedAtLabel && updatedAtLabel) {
      dayMeta.updatedAtLabel = updatedAtLabel;
    }

    // Parse info rows (Nachrichten zum Tag, Blockierte Räume, Abwesende Klassen)
    $('tr.info').each((_, row) => {
      const cells = $(row)
        .find('td, th')
        .map((__, c) => cleanText($(c).text()))
        .get()
        .filter(Boolean);
      if (cells.length >= 2) {
        const key = cells[0].toLowerCase();
        const val = cells.slice(1).join(' | ');
        if (key.includes('abwesende klassen')) {
          dayMeta.absentClasses = dayMeta.absentClasses
            ? `${dayMeta.absentClasses}, ${val}`
            : val;

          // Match each absent class token, e.g. "9C (1-6)" or "10A"
          const tokens = val.split(',').map((t) => t.trim()).filter(Boolean);
          for (const token of tokens) {
            const m = token.match(/^([A-Za-z0-9._-]+)(?:\s*\(([\d\s\-–]+)\))?/);
            if (!m) continue;
            const cls = m[1];
            classSet.add(cls);
            const periods = m[2] ? parsePeriods(m[2]) : [1, 6];
            const startPeriod = Math.max(1, periods.length ? Math.min(...periods) : 1);
            const endPeriod = Math.min(10, periods.length ? Math.max(...periods) : 6);
            const startTime = slotMap.get(startPeriod)?.start ?? '08:00';
            const endTime = slotMap.get(endPeriod)?.end ?? '13:25';

            entries.push({
              id: `${dateInfo.dateIso}-abwesend-${cls}-${startPeriod}-${endPeriod}`,
              dateIso: dateInfo.dateIso,
              dateLabel: dateInfo.dateLabel,
              weekday: dateInfo.weekday,
              klasse: cls,
              periodRaw: m[2] ?? `${startPeriod} - ${endPeriod}`,
              startPeriod,
              endPeriod,
              startTime,
              endTime,
              substituteTeacher: '---',
              originalSubject: 'Klasse abwesend',
              newSubject: '---',
              originalRoom: '---',
              newRoom: '---',
              note: `Abwesende Klassen: ${val}`,
              kind: 'abwesend',
              sourcePageUrl: url,
            });
          }
        } else if (key.includes('blockierte räume') || key.includes('blockierte raeume')) {
          dayMeta.blockedRooms = val;
        } else if (!key.includes('nachrichten zum tag')) {
          dayMeta.dailyNews.push(`${cells[0]}: ${val}`);
        }
      } else if (cells.length === 1 && !cells[0].toLowerCase().includes('nachrichten zum tag')) {
        dayMeta.dailyNews.push(cells[0]);
      }
    });

    dayMap.set(dateInfo.dateIso, dayMeta);

    // Parse main substitution table
    $('table.mon_list').each((_, table) => {
      let currentClass = '';
      $(table)
        .find('tr')
        .each((__, row) => {
          const rawCells = $(row)
            .find('td, th')
            .map((___, cell) => cleanText($(cell).text()))
            .get();

          if (rawCells.length === 0 || rawCells.every((c) => c === '')) {
            return;
          }

          // Header row
          if (
            rawCells[0].toLowerCase() === 'stunde' ||
            rawCells[0].toLowerCase() === 'std.'
          ) {
            return;
          }

          // Class section row (colspan or single populated cell)
          if (
            rawCells.length === 1 ||
            (rawCells[0] !== '' && rawCells.slice(1).every((c) => c === ''))
          ) {
            currentClass = rawCells[0];
            classSet.add(currentClass);
            return;
          }

          if (!currentClass) return;

          const periodRaw = rawCells[0];
          const periods = parsePeriods(periodRaw);
          if (periods.length === 0) return;

          const startPeriod = Math.min(...periods);
          const endPeriod = Math.max(...periods);
          const startTime = slotMap.get(startPeriod)?.start ?? '08:00';
          const endTime = slotMap.get(endPeriod)?.end ?? '08:45';

          const substituteTeacher = rawCells[1] || '---';
          const originalSubject = rawCells[2] || '---';
          const newSubject = rawCells[3] || '---';
          const originalRoom = rawCells[4] || '---';
          const newRoom = rawCells[5] || '---';
          const note = rawCells.slice(6).filter(Boolean).join(' | ');

          const textLower = `${newSubject} ${note}`.toLowerCase();
          const isEntfall =
            substituteTeacher.includes('---') ||
            textLower.includes('entfällt') ||
            textLower.includes('entfall') ||
            textLower.includes('frei');

          const kind: SubstitutionKind = isEntfall ? 'entfall' : 'vertretung';

          entries.push({
            id: `${dateInfo.dateIso}-${currentClass}-${periodRaw}-${originalSubject}-${entries.length}`,
            dateIso: dateInfo.dateIso,
            dateLabel: dateInfo.dateLabel,
            weekday: dateInfo.weekday,
            klasse: currentClass,
            periodRaw,
            startPeriod,
            endPeriod,
            startTime,
            endTime,
            substituteTeacher,
            originalSubject,
            newSubject,
            originalRoom,
            newRoom,
            note,
            kind,
            sourcePageUrl: url,
          });
        });
    });
  }

  const days = [...dayMap.values()].sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  entries.sort((a, b) => {
    const d = a.dateIso.localeCompare(b.dateIso);
    if (d !== 0) return d;
    if (a.startPeriod !== b.startPeriod) return a.startPeriod - b.startPeriod;
    return a.klasse.localeCompare(b.klasse);
  });

  const classes = [...classSet].sort((a, b) =>
    a.localeCompare(b, 'de', { numeric: true }),
  );

  return {
    schoolName,
    fetchedAt: new Date().toISOString(),
    pageCount: htmUrls.size,
    classes,
    days,
    entries,
  };
}
