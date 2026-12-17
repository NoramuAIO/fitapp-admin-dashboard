'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Dumbbell,
  FileJson,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import {
  EQUIPMENT_LABELS,
  buildDetailedExportJson,
  buildExerciseExportSummary,
  filterExportLogs,
  formatDetailedExportCsv,
  formatDetailedExportTxt,
  type DetailedExportLog,
  type EquipmentCategory,
  type ExportFilterOptions,
} from '@/lib/analyticsExport';
import { getLocalDateString } from '@/lib/fitnessCalculations';

interface ExportUserOption {
  id: number;
  name: string;
}

interface AnalyticsExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  users: ExportUserOption[];
  defaultUserId?: number | null;
}

const EQUIPMENT_ORDER: EquipmentCategory[] = [
  'machine',
  'dumbbell',
  'barbell',
  'cable',
  'bodyweight',
  'other',
];

const RANGE_OPTIONS: Array<{ id: '7d' | '1m' | '1y' | 'all' | 'custom'; label: string }> = [
  { id: '7d', label: 'Son 7 Gün' },
  { id: '1m', label: '1 Ay' },
  { id: '1y', label: '1 Yıl' },
  { id: 'all', label: 'Tüm Zamanlar' },
  { id: 'custom', label: 'Özel Tarih' },
];

function triggerBlobDownload(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function AnalyticsExportModal({
  isOpen,
  onClose,
  users,
  defaultUserId,
}: AnalyticsExportModalProps) {
  const [allLogs, setAllLogs] = useState<DetailedExportLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedUserId, setSelectedUserId] = useState<number | 'all'>(
    defaultUserId ?? 'all'
  );
  const [selectedEquipments, setSelectedEquipments] = useState<EquipmentCategory[]>([]);
  const [muscleGroup, setMuscleGroup] = useState<string>('all');
  const [timeRange, setTimeRange] = useState<'7d' | '1m' | '1y' | 'all' | 'custom'>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedExercises, setSelectedExercises] = useState<string[]>([]);
  const [previewTab, setPreviewTab] = useState<'logs' | 'summary' | 'txt'>('logs');
  const [copiedTxt, setCopiedTxt] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedUserId(defaultUserId ?? 'all');
  }, [isOpen, defaultUserId]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const fetchAllExportLogs = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/analytics/export?range=all&format=json', {
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const payload = await res.json();
        if (active) {
          setAllLogs(Array.isArray(payload?.logs) ? payload.logs : []);
        }
      } catch (err) {
        console.error('Export data load failed:', err);
        if (active) {
          setErrorMsg('Dışa aktarma verileri yüklenemedi. Lütfen tekrar deneyin.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchAllExportLogs();
    return () => {
      active = false;
    };
  }, [isOpen]);

  const activeFilters: ExportFilterOptions = useMemo(
    () => ({
      userId: selectedUserId,
      equipments: selectedEquipments.length > 0 ? selectedEquipments : undefined,
      equipment: selectedEquipments.length === 1 ? selectedEquipments[0] : 'all',
      muscleGroup,
      timeRange,
      startDate: timeRange === 'custom' && startDate ? startDate : undefined,
      endDate: timeRange === 'custom' && endDate ? endDate : undefined,
      searchQuery,
      exerciseNames: selectedExercises.length > 0 ? selectedExercises : undefined,
    }),
    [
      selectedUserId,
      selectedEquipments,
      muscleGroup,
      timeRange,
      startDate,
      endDate,
      searchQuery,
      selectedExercises,
    ]
  );

  const preExerciseLogs = useMemo(
    () =>
      filterExportLogs(allLogs, {
        ...activeFilters,
        exerciseNames: undefined,
      }),
    [allLogs, activeFilters]
  );

  const filteredLogs = useMemo(
    () => filterExportLogs(allLogs, activeFilters),
    [allLogs, activeFilters]
  );

  const exerciseSummary = useMemo(
    () => buildExerciseExportSummary(filteredLogs),
    [filteredLogs]
  );

  const availableMuscles = useMemo(() => {
    const set = new Set<string>();
    for (const log of allLogs) {
      if (log.muscleGroup) set.add(log.muscleGroup);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [allLogs]);

  const availableExercises = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const log of preExerciseLogs) {
      countMap.set(log.exerciseName, (countMap.get(log.exerciseName) || 0) + 1);
    }
    return Array.from(countMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'tr'));
  }, [preExerciseLogs]);

  const equipmentCounts = useMemo(() => {
    const baseLogs = filterExportLogs(allLogs, {
      userId: selectedUserId,
      muscleGroup,
      timeRange,
      startDate: timeRange === 'custom' && startDate ? startDate : undefined,
      endDate: timeRange === 'custom' && endDate ? endDate : undefined,
    });
    const map: Record<EquipmentCategory, number> = {
      machine: 0,
      dumbbell: 0,
      barbell: 0,
      cable: 0,
      bodyweight: 0,
      other: 0,
    };
    for (const log of baseLogs) {
      map[log.equipment] = (map[log.equipment] || 0) + 1;
    }
    return map;
  }, [allLogs, selectedUserId, muscleGroup, timeRange, startDate, endDate]);

  const totals = useMemo(() => {
    const totalSets = filteredLogs.reduce((s, r) => s + r.sets, 0);
    const totalReps = filteredLogs.reduce((s, r) => s + r.sets * r.reps, 0);
    const totalVolume = Math.round(
      filteredLogs.reduce((s, r) => s + r.volumeKg, 0) * 10
    ) / 10;
    return { totalSets, totalReps, totalVolume };
  }, [filteredLogs]);

  const txtPreview = useMemo(
    () => (previewTab === 'txt' ? formatDetailedExportTxt(filteredLogs, activeFilters) : ''),
    [previewTab, filteredLogs, activeFilters]
  );

  if (!isOpen) return null;

  const toggleEquipment = (eq: EquipmentCategory) => {
    setSelectedEquipments((prev) =>
      prev.includes(eq) ? prev.filter((item) => item !== eq) : [...prev, eq]
    );
  };

  const toggleExercise = (name: string) => {
    setSelectedExercises((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const resetFilters = () => {
    setSelectedUserId(defaultUserId ?? 'all');
    setSelectedEquipments([]);
    setMuscleGroup('all');
    setTimeRange('all');
    setStartDate('');
    setEndDate('');
    setSearchQuery('');
    setSelectedExercises([]);
  };

  const todaySlug = getLocalDateString(new Date()) || 'rapor';

  const handleDownloadTxt = () => {
    const txt = formatDetailedExportTxt(filteredLogs, activeFilters);
    triggerBlobDownload(
      txt,
      'text/plain;charset=utf-8',
      `noramu-kilo-raporu-${todaySlug}.txt`
    );
  };

  const handleDownloadCsv = () => {
    const csv = formatDetailedExportCsv(filteredLogs);
    triggerBlobDownload(
      csv,
      'text/csv;charset=utf-8',
      `noramu-kilo-raporu-${todaySlug}.csv`
    );
  };

  const handleDownloadJson = () => {
    const json = JSON.stringify(buildDetailedExportJson(filteredLogs, activeFilters), null, 2);
    triggerBlobDownload(
      json,
      'application/json;charset=utf-8',
      `noramu-kilo-raporu-${todaySlug}.json`
    );
  };

  const handleCopyTxt = async () => {
    try {
      const txt = formatDetailedExportTxt(filteredLogs, activeFilters);
      await navigator.clipboard.writeText(txt);
      setCopiedTxt(true);
      setTimeout(() => setCopiedTxt(false), 2000);
    } catch (err) {
      console.error('Copy failed:', err);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#2A2A2A] bg-[#121212] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#242424] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#6366F1] to-[#8B5CF6] text-white">
              <Download size={18} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                Detaylı Kilo &amp; Performans Exportu
              </h2>
              <p className="text-xs text-gray-400">
                Makine, Dumbbell, Barbell, Kablo bazında tarih, kg, set, tekrar ve RIR dökümü
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-gray-400 transition hover:bg-[#1E1E1E] hover:text-white"
            aria-label="Kapat"
          >
            <X size={20} />
          </button>
        </div>

        {/* Filters */}
        <div className="space-y-4 border-b border-[#222] bg-[#161616] px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-400">
                <Filter size={13} /> Ekipman:
              </span>
              <button
                type="button"
                onClick={() => setSelectedEquipments([])}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  selectedEquipments.length === 0
                    ? 'bg-[#6366F1] text-white'
                    : 'border border-[#2A2A2A] bg-[#1E1E1E] text-gray-300 hover:border-[#3A3A3A]'
                }`}
              >
                Tümü ({Object.values(equipmentCounts).reduce((a, b) => a + b, 0)})
              </button>
              {EQUIPMENT_ORDER.map((eq) => {
                const active = selectedEquipments.includes(eq);
                const count = equipmentCounts[eq] || 0;
                return (
                  <button
                    key={eq}
                    type="button"
                    onClick={() => toggleEquipment(eq)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'bg-[#8B5CF6] text-white'
                        : 'border border-[#2A2A2A] bg-[#1E1E1E] text-gray-300 hover:border-[#3A3A3A]'
                    }`}
                  >
                    {EQUIPMENT_LABELS[eq]} ({count})
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-indigo-400 transition hover:text-indigo-300"
            >
              Filtreleri Sıfırla
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* Athlete */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-400">
                Sporcu
              </label>
              <select
                value={selectedUserId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedUserId(val === 'all' ? 'all' : Number(val));
                }}
                className="w-full rounded-xl border border-[#2A2A2A] bg-[#101010] px-3 py-2 text-xs text-white focus:border-[#6366F1] focus:outline-none"
              >
                <option value="all">Tüm Sporcular</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Muscle Group */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-400">
                Kas Grubu
              </label>
              <select
                value={muscleGroup}
                onChange={(e) => setMuscleGroup(e.target.value)}
                className="w-full rounded-xl border border-[#2A2A2A] bg-[#101010] px-3 py-2 text-xs text-white focus:border-[#6366F1] focus:outline-none"
              >
                <option value="all">Tüm Kas Grupları</option>
                {availableMuscles.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {/* Date Range */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-400">
                Zaman Aralığı
              </label>
              <div className="flex flex-wrap gap-1 rounded-xl border border-[#2A2A2A] bg-[#101010] p-1">
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTimeRange(opt.id)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      timeRange === opt.id
                        ? 'bg-[#6366F1] text-white'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Exercise Search */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-gray-400">
                Hareket / Antrenman Ara
              </label>
              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Örn: Dumbbell Pullover..."
                  className="w-full rounded-xl border border-[#2A2A2A] bg-[#101010] py-2 pl-8 pr-3 text-xs text-white placeholder-gray-500 focus:border-[#6366F1] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {timeRange === 'custom' && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">Başlangıç:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-lg border border-[#2A2A2A] bg-[#101010] px-2.5 py-1.5 text-xs text-white focus:border-[#6366F1] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">Bitiş:</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded-lg border border-[#2A2A2A] bg-[#101010] px-2.5 py-1.5 text-xs text-white focus:border-[#6366F1] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Exercise multi-select chips */}
          {availableExercises.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span>
                  Spesifik Hareket Seç ({selectedExercises.length > 0 ? `${selectedExercises.length} seçili` : 'Tümü'})
                </span>
                {selectedExercises.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedExercises([])}
                    className="text-indigo-400 hover:text-indigo-300"
                  >
                    Seçimi Temizle
                  </button>
                )}
              </div>
              <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto pr-1">
                {availableExercises.slice(0, 40).map((ex) => {
                  const active = selectedExercises.includes(ex.name);
                  return (
                    <button
                      key={ex.name}
                      type="button"
                      onClick={() => toggleExercise(ex.name)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                        active
                          ? 'bg-emerald-600 text-white'
                          : 'border border-[#2A2A2A] bg-[#111] text-gray-300 hover:border-[#3D3D3D]'
                      }`}
                    >
                      <Dumbbell size={10} />
                      <span>{ex.name}</span>
                      <span className="opacity-70">({ex.count})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Summary KPI Strip + Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222] bg-[#141414] px-6 py-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="text-gray-400">
              Kayıt: <strong className="text-white">{filteredLogs.length}</strong>
            </span>
            <span className="text-gray-400">
              Hareket: <strong className="text-white">{exerciseSummary.length}</strong>
            </span>
            <span className="text-gray-400">
              Toplam Set: <strong className="text-white">{totals.totalSets}</strong>
            </span>
            <span className="text-gray-400">
              Toplam Tekrar: <strong className="text-white">{totals.totalReps}</strong>
            </span>
            <span className="text-gray-400">
              Hacim:{' '}
              <strong className="text-emerald-400">
                {totals.totalVolume.toLocaleString('tr-TR')} kg
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-[#2A2A2A] bg-[#0F0F0F] p-1">
            {[
              { id: 'logs' as const, label: 'Kayıt Tablosu' },
              { id: 'summary' as const, label: 'Hareket Özeti' },
              { id: 'txt' as const, label: 'TXT Rapor Önizleme' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPreviewTab(tab.id)}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  previewTab === tab.id
                    ? 'bg-[#262626] text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-[260px] flex-1 overflow-y-auto px-6 py-4">
          {loading ? (
            <div className="flex h-56 items-center justify-center gap-2 text-sm text-gray-400">
              <Loader2 size={18} className="animate-spin text-[#6366F1]" />
              Detaylı analiz kayıtları yükleniyor...
            </div>
          ) : errorMsg ? (
            <div className="flex h-56 items-center justify-center text-sm text-rose-400">
              {errorMsg}
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-sm text-gray-500">
              Seçili filtrelere uygun antrenman kaydı bulunamadı.
            </div>
          ) : previewTab === 'logs' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#252525] text-[11px] uppercase tracking-wider text-gray-400">
                  <tr>
                    <th className="py-2.5 pr-3">Tarih</th>
                    <th className="py-2.5 pr-3">Hareket</th>
                    <th className="py-2.5 pr-3">Ekipman</th>
                    <th className="py-2.5 pr-3">Kilo</th>
                    <th className="py-2.5 pr-3">Set × Tekrar / Süre</th>
                    <th className="py-2.5 pr-3">RIR</th>
                    <th className="py-2.5 pr-3">Hacim</th>
                    <th className="py-2.5 pr-3">1RM</th>
                    <th className="py-2.5">Antrenman / Not</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1E1E]">
                  {filteredLogs.slice(0, 250).map((log) => (
                    <tr key={String(log.id)} className="hover:bg-[#191919]">
                      <td className="whitespace-nowrap py-2.5 pr-3 text-gray-300">
                        <div>{log.date}</div>
                        <div className="text-[10px] text-gray-500">{log.time}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-white">{log.exerciseName}</div>
                        <div className="text-[10px] text-gray-500">
                          {log.muscleGroup}
                          {selectedUserId === 'all' ? ` · ${log.userName}` : ''}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3">
                        <span className="rounded-md bg-[#1F1F29] px-2 py-0.5 text-[11px] text-indigo-300">
                          {log.equipmentLabel}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-semibold text-white">
                        {log.weightKg !== null ? `${log.weightKg} kg` : '-'}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-gray-200">
                        {log.durationLabel
                          ? `${log.sets > 0 ? `${log.sets} set · ` : ''}${log.durationLabel}`
                          : `${log.sets} set × ${log.reps} tekrar`}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3">
                        {log.rir ? (
                          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                            RIR {log.rir}
                          </span>
                        ) : (
                          <span className="text-gray-600">-</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-emerald-400">
                        {log.volumeKg > 0 ? `${log.volumeKg.toLocaleString('tr-TR')} kg` : '-'}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-gray-300">
                        {log.estimated1RM !== null ? `${log.estimated1RM} kg` : '-'}
                      </td>
                      <td className="py-2.5 text-gray-400">
                        <div className="max-w-[240px] truncate">{log.workoutName}</div>
                        {log.cleanNote && (
                          <div className="max-w-[240px] truncate text-[10px] text-gray-500">
                            {log.cleanNote}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredLogs.length > 250 && (
                <p className="mt-3 text-center text-[11px] text-gray-500">
                  Tabloda ilk 250 kayıt gösteriliyor; indirilen dosyada tüm{' '}
                  {filteredLogs.length} kayıt yer alır.
                </p>
              )}
            </div>
          ) : previewTab === 'summary' ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {exerciseSummary.map((ex) => (
                <div
                  key={ex.exerciseName}
                  className="rounded-xl border border-[#242424] bg-[#181818] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-white">{ex.exerciseName}</h4>
                      <p className="text-[11px] text-gray-400">
                        {ex.equipmentLabel} · {ex.muscleGroup}
                      </p>
                    </div>
                    {ex.latestRir && (
                      <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        Son RIR: {ex.latestRir}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-[#111] p-2">
                      <span className="block text-[10px] text-gray-500">Maks Kilo</span>
                      <strong className="text-white">
                        {ex.maxWeightKg !== null ? `${ex.maxWeightKg} kg` : '-'}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-[#111] p-2">
                      <span className="block text-[10px] text-gray-500">En İyi 1RM</span>
                      <strong className="text-indigo-300">
                        {ex.best1RM !== null ? `${ex.best1RM} kg` : '-'}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-[#111] p-2">
                      <span className="block text-[10px] text-gray-500">Toplam Set</span>
                      <strong className="text-white">
                        {ex.totalSets} set ({ex.sessionCount} kayıt)
                      </strong>
                    </div>
                    <div className="rounded-lg bg-[#111] p-2">
                      <span className="block text-[10px] text-gray-500">Toplam Hacim</span>
                      <strong className="text-emerald-400">
                        {ex.totalVolumeKg.toLocaleString('tr-TR')} kg
                      </strong>
                    </div>
                  </div>
                  <div className="mt-2 text-[11px] text-gray-400">
                    Son: {ex.latestDate} ·{' '}
                    {ex.latestDurationLabel
                      ? `${ex.latestSets} set · ${ex.latestDurationLabel}`
                      : `${ex.latestWeightKg !== null ? `${ex.latestWeightKg} kg · ` : ''}${ex.latestSets} set × ${ex.latestReps} tekrar`}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <pre className="whitespace-pre-wrap rounded-xl border border-[#242424] bg-[#0D0D0D] p-4 font-mono text-xs leading-relaxed text-gray-200">
              {txtPreview}
            </pre>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#242424] bg-[#141414] px-6 py-4">
          <button
            type="button"
            onClick={handleCopyTxt}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-2 rounded-xl border border-[#2E2E2E] bg-[#1C1C1C] px-4 py-2 text-xs font-semibold text-gray-200 transition hover:bg-[#242424] disabled:opacity-40"
          >
            {copiedTxt ? <Check size={15} className="text-emerald-400" /> : <Copy size={15} />}
            {copiedTxt ? 'Kopyalandı' : 'TXT Panoya Kopyala'}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTxt}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[#6366F1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#5558E3] disabled:opacity-40"
            >
              <FileText size={15} />
              TXT Rapor İndir
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-40"
            >
              <FileSpreadsheet size={15} />
              CSV (Excel) İndir
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-[#343434] bg-[#202020] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2A2A2A] disabled:opacity-40"
            >
              <FileJson size={15} />
              JSON İndir
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
