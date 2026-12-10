import { useState } from 'react';
import { Check, Copy, Download, ExternalLink } from 'lucide-react';
import {
  FIXED_DSB_SYNC_PY,
  FIXED_SYNC_YML,
} from '../lib/githubFixTemplates';

const RAW_GITHUB_ICS_URL =
  'https://raw.githubusercontent.com/antonvoemel-bot/dsb-kalender/main/entfaelle.ics';

export function GitHubFixView() {
  const [activeFile, setActiveFile] = useState<'py' | 'yml'>('py');
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  const code = activeFile === 'py' ? FIXED_DSB_SYNC_PY : FIXED_SYNC_YML;
  const filename =
    activeFile === 'py' ? 'dsb_sync.py' : '.github/workflows/sync.yml';

  async function handleCopy(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFile(id);
      setTimeout(() => setCopiedFile(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  function handleDownload(content: string, name: string) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Root Cause Comparison */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Reparatur für antonvoemel-bot/dsb-kalender
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Ersetze <span className="font-mono">dsb_sync.py</span> und{' '}
              <span className="font-mono">.github/workflows/sync.yml</span> in deinem
              Repository, damit <span className="font-mono">entfaelle.ics</span> sauber
              synchronisiert.
            </p>
          </div>
          <a
            href="https://github.com/antonvoemel-bot/dsb-kalender"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            Repo öffnen
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="p-4 border border-slate-200 rounded-lg space-y-1.5">
            <div className="text-xs font-semibold text-slate-900">
              1. Echtes Datum statt 24.08.2026
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Liest gezielt <span className="font-mono">div.mon_title</span> („9.12.2026
              Mittwoch“) statt im Seitentext das „gültig ab 24.08.2026“-Datum zu erwischen.
            </p>
          </div>
          <div className="p-4 border border-slate-200 rounded-lg space-y-1.5">
            <div className="text-xs font-semibold text-slate-900">
              2. Gültiges RFC-5545-Format
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Ergänzt <span className="font-mono">DTSTAMP</span>, saubere UTC-Zeiten (
              <span className="font-mono">Z</span>), <span className="font-mono">UID</span>s
              ohne Leerzeichen und <span className="font-mono">METHOD:PUBLISH</span>.
            </p>
          </div>
          <div className="p-4 border border-slate-200 rounded-lg space-y-1.5">
            <div className="text-xs font-semibold text-slate-900">
              3. Schutz &amp; Secrets
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Überschreibt <span className="font-mono">entfaelle.ics</span> bei DSB-Ausfall
              nicht mehr mit einer leeren Datei und nutzt GitHub Secrets statt Klartext-Passwort.
            </p>
          </div>
        </div>
      </div>

      {/* Raw GitHub URL Box */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="text-xs font-semibold text-slate-900">
            Richtige Abo-URL für deinen Kalender (GitHub Raw)
          </div>
          <div className="font-mono text-xs text-slate-600 truncate">
            {RAW_GITHUB_ICS_URL}
          </div>
        </div>
        <button
          type="button"
          onClick={() => handleCopy(RAW_GITHUB_ICS_URL, 'raw')}
          className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copiedFile === 'raw' ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              Kopiert
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              Raw-URL kopieren
            </>
          )}
        </button>
      </div>

      {/* Code Viewer */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveFile('py')}
              className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeFile === 'py'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              dsb_sync.py
            </button>
            <button
              type="button"
              onClick={() => setActiveFile('yml')}
              className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeFile === 'yml'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              .github/workflows/sync.yml
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy(code, activeFile)}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedFile === activeFile ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Kopiert
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Code kopieren
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                handleDownload(
                  code,
                  activeFile === 'py' ? 'dsb_sync.py' : 'sync.yml',
                )
              }
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {activeFile === 'py' ? 'dsb_sync.py' : 'sync.yml'}
            </button>
          </div>
        </div>

        <div className="bg-slate-950 p-4 overflow-x-auto max-h-[480px]">
          <div className="text-[11px] font-mono text-slate-400 mb-2">
            {filename}
          </div>
          <pre className="text-xs font-mono text-slate-100 leading-relaxed">
            {code}
          </pre>
        </div>
      </div>

      {/* GitHub Secrets Checklist */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">
          Kurzanleitung für GitHub Actions Secrets
        </h3>
        <ol className="text-xs text-slate-600 space-y-1.5 list-decimal list-inside leading-relaxed">
          <li>
            Öffne auf GitHub <span className="font-medium text-slate-800">Settings → Secrets and variables → Actions</span> und lege{' '}
            <span className="font-mono text-slate-800">DSB_USER</span> sowie{' '}
            <span className="font-mono text-slate-800">DSB_PASS</span> an (und lösche danach am besten das alte Passwort aus dem Repo).
          </li>
          <li>
            Ersetze <span className="font-mono text-slate-800">dsb_sync.py</span> und{' '}
            <span className="font-mono text-slate-800">.github/workflows/sync.yml</span> mit den obigen Dateien.
          </li>
          <li>
            Starte einmal manuell den Workflow unter <span className="font-medium text-slate-800">Actions → DSB Kalender Sync → Run workflow</span>. Danach ist{' '}
            <span className="font-mono text-slate-800">entfaelle.ics</span> sofort aktuell.
          </li>
        </ol>
      </div>
    </div>
  );
}
