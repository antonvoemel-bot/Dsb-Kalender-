export interface LessonSlot {
  period: number;
  start: string;
  end: string;
}

export type SubstitutionKind = 'entfall' | 'vertretung' | 'abwesend' | 'info';

export interface DsbEntry {
  id: string;
  dateIso: string; // YYYY-MM-DD
  dateLabel: string; // e.g. 09.12.2026
  weekday: string; // e.g. Mittwoch
  klasse: string;
  periodRaw: string;
  startPeriod: number;
  endPeriod: number;
  startTime: string;
  endTime: string;
  substituteTeacher: string;
  originalSubject: string;
  newSubject: string;
  originalRoom: string;
  newRoom: string;
  note: string;
  kind: SubstitutionKind;
  sourcePageUrl: string;
}

export interface DsbDayMeta {
  dateIso: string;
  dateLabel: string;
  weekday: string;
  schoolHeader: string;
  updatedAtLabel: string;
  blockedRooms: string;
  absentClasses: string;
  dailyNews: string[];
  pageUrls: string[];
}

export interface DsbPlanResponse {
  schoolName: string;
  fetchedAt: string;
  pageCount: number;
  classes: string[];
  days: DsbDayMeta[];
  entries: DsbEntry[];
}

export interface IcsValidationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface IcsPreviewResponse {
  icsText: string;
  eventCount: number;
  checks: IcsValidationCheck[];
}

export const DEFAULT_LESSON_SLOTS: LessonSlot[] = [
  { period: 1, start: '08:00', end: '08:45' },
  { period: 2, start: '08:50', end: '09:35' },
  { period: 3, start: '09:55', end: '10:40' },
  { period: 4, start: '10:45', end: '11:30' },
  { period: 5, start: '11:50', end: '12:35' },
  { period: 6, start: '12:40', end: '13:25' },
  { period: 7, start: '13:30', end: '14:15' },
  { period: 8, start: '14:20', end: '15:05' },
  { period: 9, start: '15:10', end: '15:55' },
  { period: 10, start: '16:00', end: '16:45' },
];
