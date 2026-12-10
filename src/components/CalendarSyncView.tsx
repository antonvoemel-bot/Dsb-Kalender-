import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  XCircle,
} from 'lucide-react';
import type {
  DsbPlanResponse,
  IcsPreviewResponse,
  LessonSlot,
} from '../lib/dsbTypes';

interface CalendarSyncViewProps {
  plan: DsbPlanResponse | null;
  selectedClass: string;
  onSelectClass: (klasse: string) => void;
  sessionToken: string | null;
  serverConfigured: boolean;
  appUrl: string;
  slots: LessonSlot[];
  onUpdateSlot: (period: number, field: 'start' | 'end', value: string) => void;
  onResetSlots: () => void;
}

export function CalendarSyncView({
  plan,
  selectedClass,
  onSelectClass,
  sessionToken,
  serverConfigured,
  appUrl,
  slots,
  onUpdateSlot,
  onResetSlots,
}: CalendarSyncViewProps) {
  const [mode, setMode] = useState<'all' | 'entfall'>('all');
  const [preview, setPreview] = useState<IcsPreviewResponse | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showRawIcs, setShowRawIcs] = useState(false);
  const [showTimeEditor, setShowTimeEditor] = useState(false);

  const origin = useMemo(() => {
    if (appUrl && appUrl.startsWith('http')) return appUrl.replace(/\/$/, '');
    if (typeof window !== 'undefined') return window.location.origin;
    return '';
  }, [appUrl]);

  const feedUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set('klasse', selectedClass);
    if (mode === 'entfall') params.set('mode', 'entfall');
    if (!serverConfigured && sessionToken) {
      params.set('token', sessionToken);
    }
    return `${origin}/api/calendar.ics?${params.toString()}`;
  }, [origin, selectedClass, mode, serverConfigured, sessionToken]);

  useEffect(() => {
    let active = true;
    async function loadPreview() {
      const res = await fetch('/api/ics/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entries: plan?.entries ?? [],
          klasse: selectedClass,
          mode,
          slots,
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as IcsPreviewResponse;
      if (active) setPreview(data);
    }
    loadPreview();
    return () => {
      active = false;
    };
  }, [plan, selectedClass, mode, slots]);

  async function handleCopyFeedUrl() {
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback ignored
    }
  }

  function handleDownloadIcs() {
    if (!preview?.icsText) return;
    const blob = new Blob([preview.icsText], {
      type: 'text/calendar;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dsb-${selectedClass.toLowerCase()}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const allChecksPassed =
    preview?.checks.every((c) => c.passed) ?? false;

  return (
    <div className="space-y-6">
      {/* Subscription URL Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Live Kalender-Abo (.ics)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Abonniere diese URL einmalig in Apple Kalender, Google Kalender, Outlook oder Tuta.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Klasse für Kalender-Abo"
              value={selectedClass}
              onChange={(e) => onSelectClass(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-900"
            >
              <option value="ALLE">Alle Klassen</option>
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
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'entfall'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Nur Entfall
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            readOnly
            value={feedUrl}
            aria-label="ICS Abo-URL"
            onClick={(e) => e.currentTarget.select()}
            className="flex-1 h-10 px-3 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="button"
            onClick={handleCopyFeedUrl}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedUrl ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Kopiert
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Abo-Link kopieren
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownloadIcs}
            disabled={!preview}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            .ics laden
          </button>
        </div>

        {!serverConfigured && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Hinweis: Dieser Link nutzt deinen temporären Sitzungs-Token. Für ein dauerhaftes
            Kalender-Abo ohne Sitzungsablauf hinterlege{' '}
            <span className="font-mono">DSB_USER</span> &amp;{' '}
            <span className="font-mono">DSB_PASS</span> in den App-Secrets oder aktualisiere
            dein GitHub-Repository im Tab „GitHub-Repo Fix“.
          </p>
        )}
      </div>

      {/* RFC 5545 Validation Checks */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              RFC 5545 Kalender-Validierung
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {preview
                ? `${preview.eventCount} Termine im generierten Feed · ${
                    allChecksPassed ? 'Alle Prüfungen bestanden' : 'Hinweise prüfen'
                  }`
                : 'Prüfe generierten Kalender...'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRawIcs((v) => !v)}
            className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showRawIcs ? 'Quelltext verbergen' : 'ICS-Quelltext anzeigen'}
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {(preview?.checks ?? []).map((chk) => (
            <div
              key={chk.id}
              className="px-6 py-3 flex items-center justify-between gap-4 text-xs"
            >
              <div className="flex items-center gap-2.5">
                {chk.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                )}
                <span className="font-medium text-slate-900">{chk.label}</span>
              </div>
              <span className="text-slate-600 text-right">{chk.detail}</span>
            </div>
          ))}
        </div>

        {showRawIcs && preview && (
          <div className="border-t border-slate-200 bg-slate-950 p-4 overflow-x-auto">
            <pre className="text-xs font-mono text-slate-200 leading-relaxed whitespace-pre">
              {preview.icsText}
            </pre>
          </div>
        )}
      </div>

      {/* Client Setup Guides */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Apple Kalender (iPhone / Mac)
            </h3>
            <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Kalender öffnen → <span className="font-medium text-slate-800">Kalender hinzufügen</span>{' '}
            → <span className="font-medium text-slate-800">Kalenderabonnement hinzufügen</span> →
            Abo-Link (oder GitHub Raw-URL) einfügen und Aktualisierung auf „Stündlich“ stellen.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Google Kalender / Outlook / Tuta
            </h3>
            <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Im Web-Kalender unter <span className="font-medium text-slate-800">Weitere Kalender (+)</span>{' '}
            → <span className="font-medium text-slate-800">Per URL</span> die Abo-URL einfügen.
            Hinweis: Google Kalender fragt externe URLs nur alle 12–24 Stunden ab; Apple &amp; Outlook aktualisieren schneller.
          </p>
        </div>
      </div>

      {/* Lesson Times Editor */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <span className="text-sm font-semibold text-slate-900">
              Stundenzeiten (1.–10. Stunde)
            </span>
          </div>
          <div className="flex items-center gap-3">
            {showTimeEditor && (
              <button
                type="button"
                onClick={onResetSlots}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Standard zurücksetzen
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowTimeEditor((v) => !v)}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              {showTimeEditor ? 'Ausblenden' : 'Zeiten anpassen'}
            </button>
          </div>
        </div>

        {showTimeEditor && (
          <div className="border-t border-slate-200 p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {slots.map((slot) => (
              <div
                key={slot.period}
                className="p-3 border border-slate-200 rounded-lg space-y-2"
              >
                <div className="text-xs font-semibold text-slate-800 tabular-nums">
                  {slot.period}. Stunde
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="time"
                    value={slot.start}
                    onChange={(e) =>
                      onUpdateSlot(slot.period, 'start', e.target.value)
                    }
                    className="w-full px-1.5 py-1 text-xs font-mono border border-slate-300 rounded tabular-nums"
                  />
                  <span className="text-xs text-slate-400">–</span>
                  <input
                    type="time"
                    value={slot.end}
                    onChange={(e) =>
                      onUpdateSlot(slot.period, 'end', e.target.value)
                    }
                    className="w-full px-1.5 py-1 text-xs font-mono border border-slate-300 rounded tabular-nums"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
