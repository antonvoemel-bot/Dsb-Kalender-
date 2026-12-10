import { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CalendarCheck2,
  CalendarSync,
  Code2,
  Download,
  LogOut,
  Table2,
} from 'lucide-react';
import { CalendarSyncView } from './components/CalendarSyncView';
import { ConnectPanel } from './components/ConnectPanel';
import { GitHubFixView } from './components/GitHubFixView';
import { GoogleCalendarView } from './components/GoogleCalendarView';
import { SubstitutionTable } from './components/SubstitutionTable';
import {
  DEFAULT_LESSON_SLOTS,
  type DsbPlanResponse,
  type LessonSlot,
} from './lib/dsbTypes';

type ActiveTab = 'plan' | 'gcal' | 'sync' | 'github';

const STORAGE_CLASS_KEY = 'dsb_sync_selected_class';
const STORAGE_SLOTS_KEY = 'dsb_sync_lesson_slots';

function loadSavedClass(fallback: string): string {
  try {
    return localStorage.getItem(STORAGE_CLASS_KEY) || fallback;
  } catch {
    return fallback;
  }
}

function loadSavedSlots(): LessonSlot[] {
  try {
    const raw = localStorage.getItem(STORAGE_SLOTS_KEY);
    if (!raw) return DEFAULT_LESSON_SLOTS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return DEFAULT_LESSON_SLOTS;
  } catch {
    return DEFAULT_LESSON_SLOTS;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('plan');
  const [serverConfigured, setServerConfigured] = useState(false);
  const [appUrl, setAppUrl] = useState('');
  const [statusLoading, setStatusLoading] = useState(true);

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [plan, setPlan] = useState<DsbPlanResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedClass, setSelectedClass] = useState<string>(() =>
    loadSavedClass('9C'),
  );
  const [slots, setSlots] = useState<LessonSlot[]>(() => loadSavedSlots());

  const handleSelectClass = (klasse: string) => {
    setSelectedClass(klasse);
    try {
      localStorage.setItem(STORAGE_CLASS_KEY, klasse);
    } catch {
      // Ignore storage errors
    }
  };

  const handleUpdateSlot = (
    period: number,
    field: 'start' | 'end',
    value: string,
  ) => {
    setSlots((prev) => {
      const next = prev.map((s) =>
        s.period === period ? { ...s, [field]: value } : s,
      );
      try {
        localStorage.setItem(STORAGE_SLOTS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleResetSlots = () => {
    setSlots(DEFAULT_LESSON_SLOTS);
    try {
      localStorage.removeItem(STORAGE_SLOTS_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const fetchPlans = useCallback(
    async (tokenOverride?: string | null) => {
      setRefreshing(true);
      setError(null);
      try {
        const activeToken = tokenOverride ?? sessionToken;
        const headers: Record<string, string> = {};
        if (activeToken) {
          headers.Authorization = `Bearer ${activeToken}`;
        }
        const res = await fetch('/api/dsb/plans', { headers });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Pläne konnten nicht geladen werden.');
          return;
        }
        setPlan(data.plan);
      } catch {
        setError('Netzwerkfehler beim Abrufen der Vertretungspläne.');
      } finally {
        setRefreshing(false);
      }
    },
    [sessionToken],
  );

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const res = await fetch('/api/dsb/status');
        const data = await res.json();
        if (!active) return;
        setServerConfigured(Boolean(data.serverConfigured));
        setAppUrl(data.appUrl || '');
        if (data.defaultClass) {
          setSelectedClass((prev) => loadSavedClass(data.defaultClass) || prev);
        }
        if (data.serverConfigured) {
          await fetchPlans(null);
        }
      } catch {
        // Ignore initial status error
      } finally {
        if (active) setStatusLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [fetchPlans]);

  const handleConnected = (token: string, loadedPlan: DsbPlanResponse) => {
    setSessionToken(token);
    setPlan(loadedPlan);
    setError(null);
  };

  const handleDisconnect = async () => {
    if (sessionToken) {
      try {
        await fetch('/api/dsb/disconnect', {
          method: 'POST',
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
      } catch {
        // Ignore disconnect error
      }
    }
    setSessionToken(null);
    setPlan(null);
    setError(null);
  };

  const handleQuickDownloadIcs = async () => {
    if (!plan) return;
    const res = await fetch('/api/ics/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entries: plan.entries,
        klasse: selectedClass,
        mode: 'all',
        slots,
      }),
    });
    if (!res.ok) return;
    const data = await res.json();
    const blob = new Blob([data.icsText], {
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
  };

  const navItems: {
    id: ActiveTab;
    label: string;
    icon: typeof Table2;
  }[] = [
    { id: 'plan', label: 'Vertretungsplan', icon: Table2 },
    { id: 'gcal', label: 'Google Calendar', icon: CalendarCheck2 },
    { id: 'sync', label: 'ICS-Abo-Feed', icon: CalendarSync },
    { id: 'github', label: 'GitHub-Repo Fix', icon: Code2 },
  ];

  const isConnected = Boolean(plan);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 bg-white border-r border-slate-200">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <a
            href="/"
            className="flex items-center gap-2.5 text-base font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            <Calendar className="w-4 h-4 text-blue-700 shrink-0" />
            <span>DSB Kalender Sync</span>
          </a>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3 text-xs text-slate-500">
          {plan ? (
            <div className="space-y-1">
              <div className="font-medium text-slate-900 truncate">
                {plan.schoolName}
              </div>
              <div className="tabular-nums">
                {plan.pageCount} Plan-Seiten · Klasse {selectedClass}
              </div>
              {sessionToken && !serverConfigured && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Abmelden
                </button>
              )}
            </div>
          ) : (
            <div>DSBmobile nicht verbunden</div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden font-bold text-base text-slate-900 whitespace-nowrap shrink-0">
              DSB Kalender Sync
            </span>
            <span className="hidden lg:inline text-sm font-medium text-slate-700 truncate">
              {activeTab === 'plan' && 'Vertretungsplan'}
              {activeTab === 'gcal' && 'Google Calendar Direktsync'}
              {activeTab === 'sync' && 'Kalender-Abo & ICS-Prüfung'}
              {activeTab === 'github' && 'GitHub-Repository Fix'}
              {plan ? ` · ${plan.schoolName}` : ''}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isConnected ? (
              <button
                type="button"
                onClick={handleQuickDownloadIcs}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                ICS laden ({selectedClass})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('github')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                GitHub-Fix
              </button>
            )}
          </div>
        </header>

        {/* Mobile Tab Navigation */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Viewport Content */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-6xl w-full mx-auto">
          {error && (
            <div
              role="alert"
              className="mb-6 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl px-4 py-3 flex items-center justify-between gap-4"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="font-medium underline cursor-pointer shrink-0"
              >
                Schließen
              </button>
            </div>
          )}

          {statusLoading ? (
            <div className="space-y-4">
              <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'plan' &&
                (plan ? (
                  <SubstitutionTable
                    plan={plan}
                    selectedClass={selectedClass}
                    onSelectClass={handleSelectClass}
                    onRefresh={() => fetchPlans()}
                    refreshing={refreshing}
                  />
                ) : (
                  <ConnectPanel
                    onConnected={handleConnected}
                    onJumpToGithubFix={() => setActiveTab('github')}
                  />
                ))}

              {activeTab === 'gcal' && (
                <GoogleCalendarView
                  plan={plan}
                  selectedClass={selectedClass}
                  onSelectClass={handleSelectClass}
                  slots={slots}
                  onGoToPlan={() => setActiveTab('plan')}
                />
              )}

              {activeTab === 'sync' &&
                (plan || serverConfigured ? (
                  <CalendarSyncView
                    plan={plan}
                    selectedClass={selectedClass}
                    onSelectClass={handleSelectClass}
                    sessionToken={sessionToken}
                    serverConfigured={serverConfigured}
                    appUrl={appUrl}
                    slots={slots}
                    onUpdateSlot={handleUpdateSlot}
                    onResetSlots={handleResetSlots}
                  />
                ) : (
                  <ConnectPanel
                    onConnected={(token, loadedPlan) => {
                      handleConnected(token, loadedPlan);
                      setActiveTab('sync');
                    }}
                    onJumpToGithubFix={() => setActiveTab('github')}
                  />
                ))}

              {activeTab === 'github' && <GitHubFixView />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
