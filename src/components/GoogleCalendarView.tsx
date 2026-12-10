import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CalendarPlus,
  ExternalLink,
  LogOut,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DsbPlanResponse, LessonSlot } from '../lib/dsbTypes';
import {
  getAccessToken,
  googleLogout,
  googleSignIn,
  initAuth,
} from '../lib/googleAuth';
import {
  buildPlannedGoogleEvents,
  createGoogleCalendar,
  deleteSyncedDsbEvents,
  listGoogleCalendars,
  listSyncedDsbEvents,
  listUpcomingCalendarEvents,
  syncEventsToGoogleCalendar,
  type GoogleCalendarEventItem,
  type GoogleCalendarSummary,
  type PlannedGoogleEvent,
} from '../lib/googleCalendarApi';

interface GoogleCalendarViewProps {
  plan: DsbPlanResponse | null;
  selectedClass: string;
  onSelectClass: (klasse: string) => void;
  slots: LessonSlot[];
  onGoToPlan: () => void;
}

type PendingConfirmation =
  | {
      type: 'sync';
      calendarId: string;
      calendarName: string;
      events: PlannedGoogleEvent[];
    }
  | {
      type: 'createCalendar';
      summary: string;
    }
  | {
      type: 'deleteSynced';
      calendarId: string;
      calendarName: string;
      events: GoogleCalendarEventItem[];
    };

function formatEventTimeRange(ev: GoogleCalendarEventItem): string {
  const startRaw = ev.start?.dateTime ?? ev.start?.date;
  const endRaw = ev.end?.dateTime ?? ev.end?.date;
  if (!startRaw) return '—';
  if (!ev.start?.dateTime) return startRaw;
  const start = new Date(startRaw);
  const end = endRaw ? new Date(endRaw) : null;
  const datePart = start.toLocaleDateString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });
  const startTime = start.toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const endTime = end
    ? end.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
    : '';
  return endTime
    ? `${datePart}, ${startTime}–${endTime}`
    : `${datePart}, ${startTime}`;
}

export function GoogleCalendarView({
  plan,
  selectedClass,
  onSelectClass,
  slots,
  onGoToPlan,
}: GoogleCalendarViewProps) {
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(() => getAccessToken());
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [calendars, setCalendars] = useState<GoogleCalendarSummary[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState<string>('primary');
  const [upcomingEvents, setUpcomingEvents] = useState<
    GoogleCalendarEventItem[]
  >([]);
  const [syncedCount, setSyncedCount] = useState<number>(0);

  const [mode, setMode] = useState<'all' | 'entfall'>('all');
  const [loadingCal, setLoadingCal] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmation | null>(null);

  useEffect(() => {
    const unsub = initAuth(
      (signedUser, accessToken) => {
        setUser(signedUser);
        setToken(accessToken);
        setNeedsAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
      },
    );
    return () => unsub();
  }, []);

  const loadCalendarData = useCallback(
    async (activeToken: string, calId: string) => {
      setLoadingCal(true);
      setError(null);
      try {
        const [calList, events, synced] = await Promise.all([
          listGoogleCalendars(activeToken),
          listUpcomingCalendarEvents(activeToken, calId),
          listSyncedDsbEvents(activeToken, calId),
        ]);
        setCalendars(calList);
        if (
          calList.length > 0 &&
          !calList.some((c) => c.id === calId)
        ) {
          setSelectedCalendarId(calList[0].id);
        }
        setUpcomingEvents(events);
        setSyncedCount(synced.length);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Google Calendar konnte nicht geladen werden.';
        setError(msg);
        if (msg.toLowerCase().includes('401') || msg.toLowerCase().includes('credential')) {
          setNeedsAuth(true);
        }
      } finally {
        setLoadingCal(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (token && !needsAuth) {
      loadCalendarData(token, selectedCalendarId);
    }
  }, [token, needsAuth, selectedCalendarId, loadCalendarData]);

  const plannedEvents = useMemo(() => {
    if (!plan) return [];
    return buildPlannedGoogleEvents(plan.entries, selectedClass, mode, slots);
  }, [plan, selectedClass, mode, slots]);

  const activeCalendar = useMemo(
    () => calendars.find((c) => c.id === selectedCalendarId) ?? null,
    [calendars, selectedCalendarId],
  );

  async function handleLogin() {
    setIsLoggingIn(true);
    setError(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google-Anmeldung wurde abgebrochen oder ist fehlgeschlagen.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleLogout() {
    await googleLogout();
    setUser(null);
    setToken(null);
    setCalendars([]);
    setUpcomingEvents([]);
    setNeedsAuth(true);
    setStatusMessage(null);
  }

  function requestSyncConfirmation() {
    if (!plan || plannedEvents.length === 0) return;
    setPendingConfirm({
      type: 'sync',
      calendarId: selectedCalendarId,
      calendarName: activeCalendar?.summary || 'Primärer Kalender',
      events: plannedEvents,
    });
  }

  function requestCreateCalendarConfirmation() {
    const summary =
      selectedClass && selectedClass !== 'ALLE'
        ? `DSB Plan (${selectedClass})`
        : 'DSB Vertretungsplan';
    setPendingConfirm({
      type: 'createCalendar',
      summary,
    });
  }

  async function requestDeleteSyncedConfirmation() {
    const activeToken = token ?? getAccessToken();
    if (!activeToken) {
      setNeedsAuth(true);
      return;
    }
    setLoadingCal(true);
    setError(null);
    try {
      const synced = await listSyncedDsbEvents(activeToken, selectedCalendarId);
      if (synced.length === 0) {
        setStatusMessage(
          'In diesem Kalender sind aktuell keine DSB-Sync-Termine vorhanden.',
        );
        return;
      }
      setPendingConfirm({
        type: 'deleteSynced',
        calendarId: selectedCalendarId,
        calendarName: activeCalendar?.summary || 'Primärer Kalender',
        events: synced,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Synchronisierte Termine konnten nicht abgerufen werden.',
      );
    } finally {
      setLoadingCal(false);
    }
  }

  async function executeConfirmedAction() {
    if (!pendingConfirm) return;
    const activeToken = token ?? getAccessToken();
    if (!activeToken) {
      setPendingConfirm(null);
      setNeedsAuth(true);
      return;
    }

    setMutating(true);
    setError(null);
    setStatusMessage(null);

    try {
      if (pendingConfirm.type === 'sync') {
        const res = await syncEventsToGoogleCalendar(
          activeToken,
          pendingConfirm.calendarId,
          pendingConfirm.events,
        );
        setStatusMessage(
          `Synchronisation abgeschlossen: ${res.created} erstellt, ${res.updated} aktualisiert, ${res.unchanged} unverändert.`,
        );
        await loadCalendarData(activeToken, pendingConfirm.calendarId);
      } else if (pendingConfirm.type === 'createCalendar') {
        const created = await createGoogleCalendar(
          activeToken,
          pendingConfirm.summary,
        );
        setSelectedCalendarId(created.id);
        setStatusMessage(
          `Neuer Google Kalender „${created.summary}“ wurde erstellt und ausgewählt.`,
        );
        await loadCalendarData(activeToken, created.id);
      } else if (pendingConfirm.type === 'deleteSynced') {
        const deleted = await deleteSyncedDsbEvents(
          activeToken,
          pendingConfirm.calendarId,
          pendingConfirm.events,
        );
        setStatusMessage(
          `${deleted} synchronisierte DSB-Termin(e) wurden entfernt.`,
        );
        await loadCalendarData(activeToken, pendingConfirm.calendarId);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Aktion in Google Calendar fehlgeschlagen.',
      );
    } finally {
      setMutating(false);
      setPendingConfirm(null);
    }
  }

  if (needsAuth || !token) {
    return (
      <div className="max-w-2xl mx-auto py-8 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-900">
              Mit Google Calendar verbinden
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Melde dich mit deinem Google-Konto an, um deine Vertretungen und
              Entfälle direkt in deinen Google Calendar zu übertragen – ohne auf
              die 24-Stunden-Verzögerung von ICS-Abo-Feeds warten zu müssen.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5"
            >
              {error}
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={handleLogin}
              disabled={isLoggingIn}
              className="gsi-material-button inline-flex items-center gap-3 px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg text-sm font-medium text-slate-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              <div className="gsi-material-button-icon w-5 h-5 shrink-0">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  style={{ display: 'block' }}
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
              <span className="gsi-material-button-contents whitespace-nowrap">
                {isLoggingIn ? 'Anmeldung läuft...' : 'Sign in with Google'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Connected Account & Target Calendar Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Google Calendar Direktsync
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Verbunden als{' '}
              <span className="font-medium text-slate-900">
                {user?.email || user?.displayName || 'Google-Konto'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Google abmelden
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-5 space-y-1.5">
            <label
              htmlFor="gcal-select"
              className="block text-xs font-medium text-slate-700"
            >
              Ziel-Kalender
            </label>
            <select
              id="gcal-select"
              value={selectedCalendarId}
              onChange={(e) => setSelectedCalendarId(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
            >
              {calendars.length === 0 && (
                <option value="primary">Primärer Kalender</option>
              )}
              {calendars.map((cal) => (
                <option key={cal.id} value={cal.id}>
                  {cal.summary}
                  {cal.primary ? ' (Standard)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 space-y-1.5">
            <label
              htmlFor="gcal-class"
              className="block text-xs font-medium text-slate-700"
            >
              Klasse &amp; Umfang
            </label>
            <div className="flex items-center gap-2">
              <select
                id="gcal-class"
                value={selectedClass}
                onChange={(e) => onSelectClass(e.target.value)}
                className="h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="ALLE">Alle</option>
                {plan &&
                  !plan.classes.includes(selectedClass) &&
                  selectedClass !== 'ALLE' && (
                    <option value={selectedClass}>{selectedClass}</option>
                  )}
                {(plan?.classes ?? ['9C']).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMode('all')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    mode === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Alles
                </button>
                <button
                  type="button"
                  onClick={() => setMode('entfall')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    mode === 'entfall'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Entfall
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-wrap items-center justify-start lg:justify-end gap-2">
            <button
              type="button"
              onClick={requestCreateCalendarConfirmation}
              className="inline-flex items-center gap-1.5 h-10 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Neuer DSB-Kalender
            </button>

            <button
              type="button"
              onClick={requestSyncConfirmation}
              disabled={!plan || plannedEvents.length === 0 || mutating}
              className="inline-flex items-center gap-1.5 h-10 px-4 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Übertragen ({plannedEvents.length})
            </button>
          </div>
        </div>

        {!plan && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
            <span>
              Melde dich noch im Tab „Vertretungsplan“ bei DSBmobile an, damit
              die aktuellen Entfälle und Vertretungen übertragen werden können.
            </span>
            <button
              type="button"
              onClick={onGoToPlan}
              className="font-semibold underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
            >
              DSBmobile verbinden
            </button>
          </div>
        )}

        {statusMessage && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-lg px-4 py-2.5">
            {statusMessage}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-4 py-2.5"
          >
            {error}
          </div>
        )}
      </div>

      {/* Upcoming Events in Selected Google Calendar */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Termine in „{activeCalendar?.summary || 'Primärer Kalender'}“
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {upcomingEvents.length} anstehende Termine · {syncedCount} davon
              über DSB Kalender Sync
            </p>
          </div>

          <div className="flex items-center gap-2">
            {syncedCount > 0 && (
              <button
                type="button"
                onClick={requestDeleteSyncedConfirmation}
                disabled={mutating || loadingCal}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                DSB-Termine entfernen ({syncedCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => loadCalendarData(token, selectedCalendarId)}
              disabled={loadingCal}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingCal ? 'animate-spin' : ''}`}
              />
              Aktualisieren
            </button>
          </div>
        </div>

        {loadingCal ? (
          <div className="p-6 space-y-3">
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : upcomingEvents.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-slate-500">
            Keine anstehenden Termine in diesem Kalender gefunden.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {upcomingEvents.map((ev) => {
              const isDsb =
                ev.extendedProperties?.private?.dsbSyncSource ===
                'dsb-kalender-sync';
              return (
                <div
                  key={ev.id}
                  className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium text-slate-900 truncate">
                      {ev.summary || '(Ohne Titel)'}
                    </div>
                    <div className="text-slate-500 font-mono tabular-nums">
                      {formatEventTimeRange(ev)}
                      {ev.location ? ` · Raum ${ev.location}` : ''}
                      {isDsb ? ' · DSB-Sync' : ''}
                    </div>
                  </div>
                  {ev.htmlLink && (
                    <a
                      href={ev.htmlLink}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
                    >
                      Öffnen
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal for All Google Calendar Mutations */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-lg">
            <h3 className="text-base font-bold text-slate-900">
              {pendingConfirm.type === 'sync' &&
                'Termine in Google Calendar schreiben?'}
              {pendingConfirm.type === 'createCalendar' &&
                'Neuen Google Kalender erstellen?'}
              {pendingConfirm.type === 'deleteSynced' &&
                'Synchronisierte DSB-Termine löschen?'}
            </h3>

            {pendingConfirm.type === 'sync' && (
              <div className="space-y-3 text-xs text-slate-600">
                <p>
                  Es werden{' '}
                  <span className="font-semibold text-slate-900">
                    {pendingConfirm.events.length} Termin(e)
                  </span>{' '}
                  in den Kalender{' '}
                  <span className="font-semibold text-slate-900">
                    „{pendingConfirm.calendarName}“
                  </span>{' '}
                  übertragen (bereits synchronisierte Termine werden aktualisiert,
                  nicht dupliziert):
                </p>
                <ul className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 bg-slate-50">
                  {pendingConfirm.events.map((ev) => (
                    <li key={ev.dsbEventKey} className="px-3 py-2">
                      <div className="font-medium text-slate-900">
                        {ev.summary}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {ev.startDateTime.replace('T', ' ').slice(0, 16)} –{' '}
                        {ev.endDateTime.slice(11, 16)}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {pendingConfirm.type === 'createCalendar' && (
              <p className="text-xs text-slate-600 leading-relaxed">
                Es wird ein neuer sekundärer Kalender mit dem Namen{' '}
                <span className="font-semibold text-slate-900">
                  „{pendingConfirm.summary}“
                </span>{' '}
                (Zeitzone Europe/Berlin) in deinem Google-Konto angelegt.
              </p>
            )}

            {pendingConfirm.type === 'deleteSynced' && (
              <div className="space-y-3 text-xs text-slate-600">
                <p>
                  Möchtest du wirklich{' '}
                  <span className="font-semibold text-red-700">
                    {pendingConfirm.events.length} DSB-Termin(e)
                  </span>{' '}
                  dauerhaft aus{' '}
                  <span className="font-semibold text-slate-900">
                    „{pendingConfirm.calendarName}“
                  </span>{' '}
                  löschen? Private andere Termine bleiben unberührt.
                </p>
                <ul className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 bg-slate-50">
                  {pendingConfirm.events.map((ev) => (
                    <li key={ev.id} className="px-3 py-2">
                      <div className="font-medium text-slate-900">
                        {ev.summary || '(Ohne Titel)'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {formatEventTimeRange(ev)}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={mutating}
                onClick={() => setPendingConfirm(null)}
                className="h-9 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={executeConfirmedAction}
                className={`h-9 px-4 text-xs font-medium text-white rounded-lg cursor-pointer disabled:opacity-60 ${
                  pendingConfirm.type === 'deleteSynced'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-blue-700 hover:bg-blue-800'
                }`}
              >
                {mutating ? 'Wird ausgeführt...' : 'Bestätigen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
