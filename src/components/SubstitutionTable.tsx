import { useMemo, useState } from 'react';
import { CalendarX2, Info, RefreshCw, Search } from 'lucide-react';
import type { DsbEntry, DsbPlanResponse } from '../lib/dsbTypes';

interface SubstitutionTableProps {
  plan: DsbPlanResponse;
  selectedClass: string;
  onSelectClass: (klasse: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
}

type KindFilter = 'all' | 'entfall' | 'vertretung';

export function SubstitutionTable({
  plan,
  selectedClass,
  onSelectClass,
  onRefresh,
  refreshing,
}: SubstitutionTableProps) {
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [selectedDay, setSelectedDay] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const classEntries = useMemo(() => {
    return plan.entries.filter((entry) => {
      if (selectedClass === 'ALLE') return true;
      return entry.klasse.toLowerCase().includes(selectedClass.toLowerCase());
    });
  }, [plan.entries, selectedClass]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classEntries.filter((entry) => {
      if (selectedDay !== 'ALL' && entry.dateIso !== selectedDay) return false;
      if (
        kindFilter === 'entfall' &&
        entry.kind !== 'entfall' &&
        entry.kind !== 'abwesend'
      ) {
        return false;
      }
      if (kindFilter === 'vertretung' && entry.kind !== 'vertretung') {
        return false;
      }
      if (q) {
        const hay = [
          entry.klasse,
          entry.originalSubject,
          entry.newSubject,
          entry.substituteTeacher,
          entry.originalRoom,
          entry.newRoom,
          entry.note,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [classEntries, selectedDay, kindFilter, searchQuery]);

  const stats = useMemo(() => {
    const entfallCount = classEntries.filter(
      (e) => e.kind === 'entfall' || e.kind === 'abwesend',
    ).length;
    const vertretungCount = classEntries.filter(
      (e) => e.kind === 'vertretung',
    ).length;
    return {
      total: classEntries.length,
      entfallCount,
      vertretungCount,
      daysCount: plan.days.length,
    };
  }, [classEntries, plan.days.length]);

  return (
    <div className="space-y-6">
      {/* Metric Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500">Klasse</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {selectedClass}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500">Einträge gesamt</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {stats.total}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500">Entfall / Abwesend</div>
          <div className="mt-1 text-2xl font-bold text-red-700 tabular-nums font-mono">
            {stats.entfallCount}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-500">Vertretungen</div>
          <div className="mt-1 text-2xl font-bold text-amber-700 tabular-nums font-mono">
            {stats.vertretungCount}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor="class-select"
              className="text-xs font-medium text-slate-600 whitespace-nowrap"
            >
              Klasse
            </label>
            <select
              id="class-select"
              value={selectedClass}
              onChange={(e) => onSelectClass(e.target.value)}
              className="h-9 px-3 text-sm font-medium bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALLE">Alle Klassen</option>
              {!plan.classes.includes(selectedClass) &&
                selectedClass !== 'ALLE' && (
                  <option value={selectedClass}>{selectedClass}</option>
                )}
              {plan.classes.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['all', 'Alle'],
                ['entfall', 'Entfall'],
                ['vertretung', 'Vertretung'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setKindFilter(value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  kindFilter === value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {plan.days.length > 0 && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              <button
                type="button"
                onClick={() => setSelectedDay('ALL')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedDay === 'ALL'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Alle Tage
              </button>
              {plan.days.map((day) => (
                <button
                  key={day.dateIso}
                  type="button"
                  onClick={() => setSelectedDay(day.dateIso)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                    selectedDay === day.dateIso
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {day.weekday ? `${day.weekday.slice(0, 2)}, ` : ''}
                  {day.dateLabel.slice(0, 5)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Fach, Raum, Lehrkraft..."
              className="w-full h-9 pl-8 pr-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            Neu laden
          </button>
        </div>
      </div>

      {/* Data Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredEntries.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <CalendarX2 className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-900">
              Keine Einträge für diese Auswahl gefunden
            </p>
            <p className="text-xs text-slate-500">
              Für {selectedClass === 'ALLE' ? 'alle Klassen' : `Klasse ${selectedClass}`} liegen im gewählten Filter aktuell keine Änderungen vor.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4 whitespace-nowrap">Datum</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Stunde</th>
                  {selectedClass === 'ALLE' && (
                    <th className="py-2.5 px-4 whitespace-nowrap">Klasse</th>
                  )}
                  <th className="py-2.5 px-4 whitespace-nowrap">Art</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Fach</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Vertreter</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Raum</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Hinweis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredEntries.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    showClass={selectedClass === 'ALLE'}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Day Info / Blocked Rooms */}
      {plan.days.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          <div className="px-4 py-3 flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>Tageshinweise &amp; Plan-Stand</span>
          </div>
          {plan.days.map((day) => (
            <div
              key={day.dateIso}
              className="px-4 py-3 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5"
            >
              <div className="space-y-1">
                <div className="font-medium text-slate-900 tabular-nums">
                  {day.weekday ? `${day.weekday}, ` : ''}
                  {day.dateLabel}
                  {day.updatedAtLabel && (
                    <span className="font-normal text-slate-500">
                      {' '}
                      · Stand: {day.updatedAtLabel}
                    </span>
                  )}
                </div>
                {day.blockedRooms && (
                  <div>Blockierte Räume: {day.blockedRooms}</div>
                )}
                {day.absentClasses && (
                  <div>Abwesende Klassen: {day.absentClasses}</div>
                )}
              </div>
              <div className="font-mono text-slate-400 shrink-0 tabular-nums">
                {day.pageUrls.length} Seite{day.pageUrls.length === 1 ? '' : 'n'}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EntryRow({
  entry,
  showClass,
}: {
  entry: DsbEntry;
  showClass: boolean;
}) {
  const isEntfall = entry.kind === 'entfall' || entry.kind === 'abwesend';
  const subjectDisplay =
    entry.newSubject &&
    entry.newSubject !== '---' &&
    entry.newSubject !== entry.originalSubject
      ? `${entry.originalSubject} → ${entry.newSubject}`
      : entry.originalSubject;

  const roomDisplay =
    entry.newRoom &&
    entry.newRoom !== '---' &&
    entry.newRoom !== entry.originalRoom
      ? entry.originalRoom && entry.originalRoom !== '---'
        ? `${entry.originalRoom} → ${entry.newRoom}`
        : entry.newRoom
      : entry.originalRoom || '---';

  return (
    <tr className="hover:bg-slate-50/80 transition-colors">
      <td className="py-2.5 px-4 whitespace-nowrap font-mono text-xs text-slate-700 tabular-nums">
        {entry.weekday ? `${entry.weekday.slice(0, 2)} ` : ''}
        {entry.dateLabel}
      </td>
      <td className="py-2.5 px-4 whitespace-nowrap">
        <div className="font-mono text-xs font-medium text-slate-900 tabular-nums">
          {entry.periodRaw}. Std
        </div>
        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
          {entry.startTime}–{entry.endTime}
        </div>
      </td>
      {showClass && (
        <td className="py-2.5 px-4 whitespace-nowrap font-medium text-slate-900">
          {entry.klasse}
        </td>
      )}
      <td className="py-2.5 px-4 whitespace-nowrap">
        <span
          className={`text-xs font-semibold ${
            isEntfall ? 'text-red-700' : 'text-amber-700'
          }`}
        >
          {entry.kind === 'abwesend'
            ? 'Abwesend'
            : entry.kind === 'entfall'
              ? 'Entfall'
              : 'Vertretung'}
        </span>
      </td>
      <td className="py-2.5 px-4 whitespace-nowrap font-medium text-slate-900">
        {subjectDisplay}
      </td>
      <td className="py-2.5 px-4 whitespace-nowrap font-mono text-xs text-slate-700">
        {entry.substituteTeacher}
      </td>
      <td className="py-2.5 px-4 whitespace-nowrap font-mono text-xs text-slate-700">
        {roomDisplay}
      </td>
      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-xs truncate">
        {entry.note || '—'}
      </td>
    </tr>
  );
}
