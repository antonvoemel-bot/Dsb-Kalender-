import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { DsbPlanResponse } from '../lib/dsbTypes';

interface ConnectPanelProps {
  onConnected: (token: string, plan: DsbPlanResponse) => void;
  onJumpToGithubFix: () => void;
}

export function ConnectPanel({
  onConnected,
  onJumpToGithubFix,
}: ConnectPanelProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError('Bitte DSB-Kennung und Passwort eingeben.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/dsb/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password: password.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Anmeldung bei DSBmobile fehlgeschlagen.');
        return;
      }
      onConnected(data.token, data.plan);
    } catch {
      setError('Netzwerkfehler beim Verbinden mit dem Server.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto py-6 space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          DSBmobile verbinden &amp; Kalender synchronisieren
        </h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
          Melde dich mit deinen DSBmobile-Schulzugangsdaten an, um den aktuellen Vertretungsplan
          sofort auszulesen, einen gültigen Kalender-Abo-Link (.ics) zu erzeugen oder die
          korrigierten Dateien für dein GitHub-Repository zu übernehmen.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="md:col-span-3 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
            <KeyRound className="w-4 h-4 text-blue-700 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">
              DSBmobile-Zugang
            </h2>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="dsb-user"
                className="block text-xs font-medium text-slate-700"
              >
                Schul-ID / Benutzername
              </label>
              <input
                id="dsb-user"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="z. B. 177802"
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="dsb-pass"
                className="block text-xs font-medium text-slate-700"
              >
                Passwort
              </label>
              <input
                id="dsb-pass"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="DSB-Passwort eingeben"
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5"
            >
              {error}
            </div>
          )}

          <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loading ? 'Verbinde mit DSBmobile...' : 'Pläne jetzt laden'}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onJumpToGithubFix}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              Direkt zum GitHub-Fix
            </button>
          </div>
        </form>

        <div className="md:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-slate-900">
            <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0" />
            <h3 className="text-sm font-semibold">Sicherheit &amp; Dauerbetrieb</h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Zugangsdaten werden ausschließlich serverseitig für die DSB-Abfrage genutzt und
            nicht im Browser-Speicher abgelegt.
          </p>
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-800">
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Für dauerhafte Kalender-Abos</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Hinterlege <span className="font-mono text-slate-800">DSB_USER</span> und{' '}
              <span className="font-mono text-slate-800">DSB_PASS</span> in den App-Secrets
              (oder als GitHub Secrets), damit dein Kalender-Link dauerhaft ohne Token funktioniert.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
