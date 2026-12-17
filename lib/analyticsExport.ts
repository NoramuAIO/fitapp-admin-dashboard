import { formatCsvCell } from './csv';
import {
  formatDurationSeconds,
  isTimedTrackingType,
  normalizeTrackingType,
  type ExerciseTrackingType,
} from './exerciseTracking';
import {
  calculateCompletionVolume,
  calculateEstimated1RM,
  deduplicateCompletions,
  extractLocalTimeString,
  getLocalDateString,
  inferMuscleGroup,
} from './fitnessCalculations';

export type EquipmentCategory =
  | 'machine'
  | 'dumbbell'
  | 'barbell'
  | 'cable'
  | 'bodyweight'
  | 'other';

export const EQUIPMENT_LABELS: Record<EquipmentCategory, string> = {
  machine: 'Makine',
  dumbbell: 'Dumbbell',
  barbell: 'Barbell',
  cable: 'Kablo',
  bodyweight: 'Vücut Ağırlığı',
  other: 'Diğer',
};

export interface DetailedExportLog {
  id: number | string;
  userId: number;
  userName: string;
  sessionId: number | null;
  exerciseId: number | null;
  exerciseName: string;
  equipment: EquipmentCategory;
  equipmentLabel: string;
  muscleGroup: string;
  trackingType: ExerciseTrackingType;
  sets: number;
  reps: number;
  weightKg: number | null;
  durationSeconds: number | null;
  durationLabel: string | null;
  volumeKg: number;
  estimated1RM: number | null;
  rir: string | null;
  cleanNote: string | null;
  workoutName: string;
  programName: string;
  completedAt: string;
  date: string;
  time: string;
  performanceSummary: string;
}

export interface ExerciseExportSummary {
  exerciseName: string;
  equipment: EquipmentCategory;
  equipmentLabel: string;
  muscleGroup: string;
  trackingType: ExerciseTrackingType;
  sessionCount: number;
  totalSets: number;
  totalReps: number;
  totalVolumeKg: number;
  totalDurationSeconds: number;
  maxWeightKg: number | null;
  avgWeightKg: number | null;
  best1RM: number | null;
  latestWeightKg: number | null;
  latestSets: number;
  latestReps: number;
  latestDurationLabel: string | null;
  latestRir: string | null;
  latestDate: string;
}

export interface ExportFilterOptions {
  userId?: number | 'all' | null;
  equipment?: EquipmentCategory | 'all' | null;
  equipments?: EquipmentCategory[] | null;
  muscleGroup?: string | 'all' | null;
  trackingType?: ExerciseTrackingType | 'all' | null;
  exerciseNames?: string[] | null;
  searchQuery?: string | null;
  timeRange?: '7d' | '1m' | '1y' | 'all' | 'custom';
  startDate?: string | null;
  endDate?: string | null;
  referenceDate?: string | null;
}

export interface DetailedExportJsonPayload {
  generatedAt: string;
  filters: ExportFilterOptions;
  totalLogs: number;
  summary: {
    uniqueExercises: number;
    totalSets: number;
    totalReps: number;
    totalVolumeKg: number;
    totalDurationSeconds: number;
  };
  summaryByExercise: ExerciseExportSummary[];
  logs: DetailedExportLog[];
}

const CABLE_REGEX =
  /\b(cable|kablo|push-?down|pushdown|face pull|rope|crossover|straight-?arm pulldown)\b/i;
const EXPLICIT_MACHINE_REGEX =
  /\b(smith|lever|machine|makine|pec deck|hack squat|leg press|leg curl|leg extension|lat pulldown|abductor|adductor|pendulum|belt squat|assisted)\b/i;
const DUMBBELL_EXPLICIT_REGEX = /\b(dumbbell|dumbell|damb[ıi]l|db)\b/i;
const BARBELL_REGEX =
  /\b(barbell|halter|ez[- ]?bar|olympic|deadlift|back squat|front squat|bench press|military press|hip thrust|bent-?over row|t-?bar row|skull ?crusher)\b/i;
const DUMBBELL_PATTERN_REGEX =
  /\b(hammer curl|arnold press|goblet|concentration curl|lateral raise|renegade row|farmer'?s? walk)\b/i;
const BODYWEIGHT_REGEX =
  /\b(crunch|crunches|plank|push-?up|pull-?up|chin-?up|dip|dips|dead hang|hanging|hollow|lunge|burpee|mountain climber|sit-?up|leg raise|knee raise|calf raise|hyperextension|back extension|superman|stretching|mobility|warm-?up)\b/i;
const FALLBACK_MACHINE_REGEX =
  /\b(chest press|shoulder press|incline press|preacher curl|seated row|rear delt fly|fly machine|press machine|row machine)\b/i;

export function classifyEquipmentType(exerciseName: string): EquipmentCategory {
  const lower = String(exerciseName || '').trim().toLowerCase();
  if (!lower) return 'other';

  if (CABLE_REGEX.test(lower) && !/\b(machine|lat pulldown)\b/i.test(lower)) {
    return 'cable';
  }
  if (EXPLICIT_MACHINE_REGEX.test(lower)) {
    return 'machine';
  }
  if (DUMBBELL_EXPLICIT_REGEX.test(lower)) {
    return 'dumbbell';
  }
  if (BARBELL_REGEX.test(lower)) {
    return 'barbell';
  }
  if (DUMBBELL_PATTERN_REGEX.test(lower)) {
    return 'dumbbell';
  }
  if (BODYWEIGHT_REGEX.test(lower)) {
    return 'bodyweight';
  }
  if (FALLBACK_MACHINE_REGEX.test(lower)) {
    return 'machine';
  }
  return 'other';
}

export function extractRirAndCleanNote(
  notes?: string | null,
  explicitRir?: string | null
): { rir: string | null; cleanNote: string | null } {
  const raw = typeof notes === 'string' ? notes : '';
  const explicit =
    explicitRir !== undefined && explicitRir !== null ? String(explicitRir).trim() : '';

  const matchedRirs: string[] = [];
  const tagScan = /\[RIR:\s*([0-9+]+)\]|(?:^|[\s,·|;-]+)RIR:\s*([0-9+]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = tagScan.exec(raw)) !== null) {
    const val = (match[1] || match[2] || '').trim();
    if (val) matchedRirs.push(val);
  }

  const parsedRir = matchedRirs.length > 0 ? matchedRirs[matchedRirs.length - 1] : null;
  const rir = explicit || parsedRir || null;

  let cleaned = raw
    .replace(/\[RIR:\s*[^\]]+\]/gi, ' ')
    .replace(/\[S[üu]re:\s*[^\]]+\]/gi, ' ')
    .replace(/(?:^|[\s,·|;-]+)RIR:\s*[0-9+]+(?:\s*[,·|;-])?/gi, ' ')
    .replace(/^[,\s·|;-]+|[,\s·|;-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (cleaned) {
    // Collapse orphan middle dots left between removed segments
    cleaned = cleaned.replace(/\s*·\s*·\s*/g, ' · ').replace(/^[,\s·|;-]+|[,\s·|;-]+$/g, '').trim();
  }

  return {
    rir,
    cleanNote: cleaned || null,
  };
}

function resolveNestedEntity<T extends Record<string, any>>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] || null : value;
}

function roundMetric(value: number, decimals = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function normalizeExportRecords(
  rawCompletions: any[],
  context?: {
    sessions?: any[];
    programDays?: any[];
    programs?: any[];
  }
): DetailedExportLog[] {
  const deduped = deduplicateCompletions(Array.isArray(rawCompletions) ? rawCompletions : []);

  const sessionMap = new Map<number, any>();
  for (const s of context?.sessions || []) {
    const sid = Number(s?.id);
    if (sid > 0) sessionMap.set(sid, s);
  }

  const dayMap = new Map<number, any>();
  for (const d of context?.programDays || []) {
    const did = Number(d?.id);
    if (did > 0) dayMap.set(did, d);
  }

  const programMap = new Map<number, any>();
  for (const p of context?.programs || []) {
    const pid = Number(p?.id);
    if (pid > 0) programMap.set(pid, p);
  }

  const logs: DetailedExportLog[] = deduped.map((row, idx) => {
    const ex = resolveNestedEntity(row?.exercises) || resolveNestedEntity(row?.exercise) || {};
    const usr = resolveNestedEntity(row?.users) || resolveNestedEntity(row?.user) || {};
    const linkedSession =
      resolveNestedEntity(row?.workout_sessions) ||
      sessionMap.get(Number(row?.sessionId ?? row?.session_id ?? 0)) ||
      null;

    const exerciseIdRaw = row?.exerciseId ?? row?.exercise_id ?? ex?.id ?? null;
    const exerciseId = exerciseIdRaw !== null && exerciseIdRaw !== undefined ? Number(exerciseIdRaw) : null;
    const exerciseName = String(
      ex?.name || row?.exerciseName || row?.exercise_name || `Hareket #${exerciseId ?? idx + 1}`
    ).trim();

    const dayObj = dayMap.get(Number(ex?.dayId ?? ex?.day_id ?? 0));
    const programId = Number(ex?.programId ?? ex?.program_id ?? dayObj?.programId ?? dayObj?.program_id ?? 0);
    const programObj = programMap.get(programId);

    const workoutName = String(
      row?.workoutName ||
        linkedSession?.workout_name ||
        linkedSession?.workoutName ||
        dayObj?.dayName ||
        dayObj?.day_name ||
        'Antrenman'
    ).trim();
    const programName = String(row?.programName || programObj?.name || '').trim();

    const equipment = classifyEquipmentType(exerciseName);
    const muscleGroup = inferMuscleGroup(
      exerciseName,
      ex?.muscleGroup ?? ex?.muscle_group ?? row?.muscleGroup ?? row?.muscle_group
    );
    const trackingType = normalizeTrackingType(
      ex?.tracking_type ?? ex?.trackingType ?? row?.tracking_type ?? row?.trackingType
    );

    const sets = Math.max(0, Number(row?.sets ?? 0) || 0);
    const reps = Math.max(0, Number(row?.reps ?? 0) || 0);

    const rawWeight = row?.weight ?? row?.weight_kg ?? null;
    const parsedWeight =
      rawWeight !== null && rawWeight !== undefined && rawWeight !== '' && Number.isFinite(Number(rawWeight))
        ? Number(rawWeight)
        : null;
    const weightKg = parsedWeight !== null && parsedWeight >= 0 ? parsedWeight : null;

    const rawDurationSec = row?.duration_seconds ?? row?.durationSeconds ?? null;
    let durationSeconds: number | null =
      rawDurationSec !== null && rawDurationSec !== undefined && Number(rawDurationSec) > 0
        ? Math.round(Number(rawDurationSec))
        : null;

    if (durationSeconds === null && isTimedTrackingType(trackingType) && reps > 0) {
      durationSeconds = reps;
    }

    const durationLabel =
      durationSeconds !== null && durationSeconds > 0
        ? formatDurationSeconds(durationSeconds)
        : null;

    const rawVolume = calculateCompletionVolume({
      sets,
      reps,
      weight: weightKg,
      tracking_type: trackingType,
      duration_seconds: durationSeconds,
    }).volume;
    const volumeKg = roundMetric(rawVolume, 1);

    const estimated1RM =
      !isTimedTrackingType(trackingType) && weightKg !== null && weightKg > 0 && reps > 0
        ? roundMetric(calculateEstimated1RM(weightKg, reps), 1)
        : null;

    const { rir, cleanNote } = extractRirAndCleanNote(row?.notes, row?.rir);

    const completedAt = String(row?.completedAt ?? row?.completed_at ?? '').trim();
    const date = getLocalDateString(completedAt) || '';
    const time = extractLocalTimeString(completedAt) || '';

    const performanceSummary = durationLabel
      ? `${sets > 0 ? `${sets} set · ` : ''}${durationLabel}`
      : `${weightKg !== null ? `${weightKg} kg · ` : ''}${sets} set × ${reps} tekrar`;

    const userId = Number(row?.userId ?? row?.user_id ?? usr?.id ?? 0);
    const userName = String(usr?.name || row?.userName || `Sporcu #${userId || '?'}`).trim();
    const sessionIdRaw = row?.sessionId ?? row?.session_id ?? linkedSession?.id ?? null;

    return {
      id: row?.id ?? `${exerciseId ?? 'ex'}-${completedAt || idx}`,
      userId,
      userName,
      sessionId: sessionIdRaw !== null && sessionIdRaw !== undefined ? Number(sessionIdRaw) : null,
      exerciseId,
      exerciseName,
      equipment,
      equipmentLabel: EQUIPMENT_LABELS[equipment],
      muscleGroup,
      trackingType,
      sets,
      reps,
      weightKg,
      durationSeconds,
      durationLabel,
      volumeKg,
      estimated1RM,
      rir,
      cleanNote,
      workoutName,
      programName,
      completedAt,
      date,
      time,
      performanceSummary,
    };
  });

  return logs.sort((a, b) => {
    const tDiff =
      (b.completedAt ? new Date(b.completedAt).getTime() : 0) -
      (a.completedAt ? new Date(a.completedAt).getTime() : 0);
    if (tDiff !== 0) return tDiff;
    return Number(b.id || 0) - Number(a.id || 0);
  });
}

function isWithinDateFilter(dateYmd: string, filters: ExportFilterOptions): boolean {
  if (!dateYmd || !/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) return false;

  const range = filters.timeRange || 'all';
  const anchorYmd =
    filters.referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.referenceDate)
      ? filters.referenceDate
      : getLocalDateString(new Date());

  if (range === 'custom') {
    if (filters.startDate && dateYmd < filters.startDate) return false;
    if (filters.endDate && dateYmd > filters.endDate) return false;
    return true;
  }

  if (range === 'all') {
    if (filters.startDate && dateYmd < filters.startDate) return false;
    if (filters.endDate && dateYmd > filters.endDate) return false;
    return true;
  }

  const targetMid = new Date(`${dateYmd}T12:00:00Z`).getTime();
  const anchorMid = new Date(`${anchorYmd}T12:00:00Z`).getTime();
  const diffDays = Math.floor((anchorMid - targetMid) / 86400000);

  if (range === '7d') return diffDays >= 0 && diffDays <= 6;
  if (range === '1m') return diffDays >= 0 && diffDays <= 29;
  if (range === '1y') return diffDays >= 0 && diffDays <= 364;
  return true;
}

export function filterExportLogs(
  logs: DetailedExportLog[],
  filters: ExportFilterOptions = {}
): DetailedExportLog[] {
  const query = String(filters.searchQuery || '').trim().toLowerCase();
  const selectedNames = Array.isArray(filters.exerciseNames) && filters.exerciseNames.length > 0
    ? new Set(filters.exerciseNames.map((n) => n.trim().toLowerCase()))
    : null;
  const equipmentList =
    Array.isArray(filters.equipments) && filters.equipments.length > 0
      ? new Set(filters.equipments)
      : null;

  return (logs || []).filter((log) => {
    if (
      filters.userId !== undefined &&
      filters.userId !== null &&
      filters.userId !== 'all' &&
      Number(log.userId) !== Number(filters.userId)
    ) {
      return false;
    }

    if (equipmentList) {
      if (!equipmentList.has(log.equipment)) return false;
    } else if (filters.equipment && filters.equipment !== 'all') {
      if (log.equipment !== filters.equipment) return false;
    }

    if (filters.muscleGroup && filters.muscleGroup !== 'all') {
      if (log.muscleGroup.toLowerCase() !== filters.muscleGroup.toLowerCase()) return false;
    }

    if (filters.trackingType && filters.trackingType !== 'all') {
      if (log.trackingType !== filters.trackingType) return false;
    }

    if (selectedNames && !selectedNames.has(log.exerciseName.toLowerCase())) {
      return false;
    }

    if (!isWithinDateFilter(log.date, filters)) {
      return false;
    }

    if (query) {
      const haystack = `${log.exerciseName} ${log.equipmentLabel} ${log.muscleGroup} ${log.workoutName} ${log.cleanNote || ''} ${log.userName}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}

export function buildExerciseExportSummary(logs: DetailedExportLog[]): ExerciseExportSummary[] {
  const grouped = new Map<string, DetailedExportLog[]>();

  for (const log of logs || []) {
    const key = log.exerciseName.toLowerCase();
    const list = grouped.get(key);
    if (list) list.push(log);
    else grouped.set(key, [log]);
  }

  const summaries: ExerciseExportSummary[] = [];

  for (const rows of grouped.values()) {
    const sorted = [...rows].sort((a, b) =>
      b.completedAt.localeCompare(a.completedAt)
    );
    const latest = sorted[0];

    let totalSets = 0;
    let totalReps = 0;
    let totalVolumeKg = 0;
    let totalDurationSeconds = 0;
    let maxWeightKg: number | null = null;
    let best1RM: number | null = null;
    const weightSamples: number[] = [];

    for (const r of sorted) {
      totalSets += r.sets;
      totalReps += r.reps;
      totalVolumeKg += r.volumeKg;
      totalDurationSeconds += r.durationSeconds || 0;
      if (r.weightKg !== null && r.weightKg > 0) {
        weightSamples.push(r.weightKg);
        if (maxWeightKg === null || r.weightKg > maxWeightKg) maxWeightKg = r.weightKg;
      }
      if (r.estimated1RM !== null && (best1RM === null || r.estimated1RM > best1RM)) {
        best1RM = r.estimated1RM;
      }
    }

    const avgWeightKg =
      weightSamples.length > 0
        ? roundMetric(weightSamples.reduce((s, w) => s + w, 0) / weightSamples.length, 1)
        : null;

    summaries.push({
      exerciseName: latest.exerciseName,
      equipment: latest.equipment,
      equipmentLabel: latest.equipmentLabel,
      muscleGroup: latest.muscleGroup,
      trackingType: latest.trackingType,
      sessionCount: sorted.length,
      totalSets,
      totalReps,
      totalVolumeKg: roundMetric(totalVolumeKg, 1),
      totalDurationSeconds,
      maxWeightKg,
      avgWeightKg,
      best1RM,
      latestWeightKg: latest.weightKg,
      latestSets: latest.sets,
      latestReps: latest.reps,
      latestDurationLabel: latest.durationLabel,
      latestRir: latest.rir,
      latestDate: latest.date,
    });
  }

  return summaries.sort((a, b) => {
    if (b.totalVolumeKg !== a.totalVolumeKg) return b.totalVolumeKg - a.totalVolumeKg;
    return b.sessionCount - a.sessionCount;
  });
}

function formatYmdTurkish(ymd: string): string {
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatDetailedExportTxt(
  logs: DetailedExportLog[],
  filters: ExportFilterOptions = {}
): string {
  const summaries = buildExerciseExportSummary(logs);
  const totalSets = logs.reduce((s, r) => s + r.sets, 0);
  const totalReps = logs.reduce((s, r) => s + r.sets * r.reps, 0);
  const totalVolume = roundMetric(logs.reduce((s, r) => s + r.volumeKg, 0), 1);

  const eqLabel =
    filters.equipment && filters.equipment !== 'all'
      ? EQUIPMENT_LABELS[filters.equipment]
      : 'Tümü';
  const rangeMap: Record<string, string> = {
    '7d': 'Son 7 Gün',
    '1m': '1 Ay',
    '1y': '1 Yıl',
    all: 'Tüm Zamanlar',
    custom: `${filters.startDate || '...'} - ${filters.endDate || '...'}`,
  };
  const rangeLabel = rangeMap[filters.timeRange || 'all'] || 'Tüm Zamanlar';

  const lines: string[] = [
    '============================================================',
    'NORAMU FITNESS - DETAYLI KİLO & PERFORMANS RAPORU',
    '============================================================',
    `Oluşturulma: ${getLocalDateString(new Date())} ${extractLocalTimeString(new Date().toISOString())}`,
    `Filtreler  : Ekipman=${eqLabel} | Dönem=${rangeLabel} | Kas=${filters.muscleGroup || 'Tümü'}`,
    `Özet       : ${summaries.length} Farklı Hareket | ${logs.length} Kayıt | ${totalSets} Set | ${totalReps} Tekrar | ${totalVolume} kg Toplam Hacim`,
    '',
    '------------------------------------------------------------',
    '1) HAREKET BAZLI PERFORMANS ÖZETİ',
    '------------------------------------------------------------',
  ];

  for (const s of summaries) {
    const maxWeightText = s.maxWeightKg !== null ? `Maks: ${s.maxWeightKg} kg` : 'Vücut Ağırlığı / Süre';
    const avgWeightText = s.avgWeightKg !== null ? `Ort: ${s.avgWeightKg} kg` : '';
    const rmText = s.best1RM !== null ? `En İyi 1RM: ${s.best1RM} kg` : '';
    const rirText = s.latestRir ? `Son RIR: ${s.latestRir}` : '';
    const metaParts = [maxWeightText, avgWeightText, rmText, `${s.sessionCount} kayıt`, `${s.totalSets} set`, `${s.totalVolumeKg} kg hacim`, rirText].filter(Boolean);
    lines.push(`• ${s.exerciseName} [${s.equipmentLabel} · ${s.muscleGroup}] -> ${metaParts.join(' | ')}`);
  }

  lines.push('');
  lines.push('------------------------------------------------------------');
  lines.push('2) DETAYLI ANTRENMAN & KİLO KAYITLARI');
  lines.push('------------------------------------------------------------');

  const groupedByExercise = new Map<string, DetailedExportLog[]>();
  for (const log of logs) {
    const bucket = groupedByExercise.get(log.exerciseName);
    if (bucket) bucket.push(log);
    else groupedByExercise.set(log.exerciseName, [log]);
  }

  for (const [exerciseName, items] of groupedByExercise.entries()) {
    const first = items[0];
    lines.push('');
    lines.push(`${exerciseName.toUpperCase()} [${first.equipmentLabel} · ${first.muscleGroup}]`);
    for (const item of items) {
      const dateDisplay = `${formatYmdTurkish(item.date)}${item.time ? ` ${item.time}` : ''}`;
      const metrics: string[] = [];
      if (item.durationLabel) {
        if (item.sets > 0) metrics.push(`${item.sets} set`);
        metrics.push(`Süre: ${item.durationLabel}`);
      } else {
        if (item.weightKg !== null) metrics.push(`${item.weightKg} kg`);
        metrics.push(`${item.sets} set × ${item.reps} tekrar`);
      }
      if (item.rir) metrics.push(`RIR: ${item.rir}`);
      if (item.volumeKg > 0) metrics.push(`Hacim: ${item.volumeKg} kg`);
      if (item.estimated1RM !== null) metrics.push(`1RM: ${item.estimated1RM} kg`);
      if (item.workoutName) metrics.push(`Antrenman: ${item.workoutName}`);
      if (item.cleanNote) metrics.push(`Not: ${item.cleanNote}`);

      lines.push(`  - ${dateDisplay} | ${metrics.join(' | ')}`);
    }
  }

  return lines.join('\n');
}

export function formatDetailedExportCsv(logs: DetailedExportLog[]): string {
  const headers = [
    'Tarih',
    'Saat',
    'Sporcu',
    'Hareket',
    'Ekipman',
    'Kas Grubu',
    'Takip Türü',
    'Ağırlık (kg)',
    'Set',
    'Tekrar',
    'Süre',
    'RIR',
    'Hacim (kg)',
    'Tahmini 1RM (kg)',
    'Antrenman',
    'Program',
    'Not',
  ];

  const rows = [headers.map((h) => formatCsvCell(h)).join(',')];

  for (const log of logs || []) {
    rows.push(
      [
        formatCsvCell(log.date),
        formatCsvCell(log.time),
        formatCsvCell(log.userName),
        formatCsvCell(log.exerciseName),
        formatCsvCell(log.equipmentLabel),
        formatCsvCell(log.muscleGroup),
        formatCsvCell(log.trackingType),
        formatCsvCell(log.weightKg ?? ''),
        formatCsvCell(log.sets),
        formatCsvCell(log.reps),
        formatCsvCell(log.durationLabel ?? ''),
        formatCsvCell(log.rir ?? ''),
        formatCsvCell(log.volumeKg),
        formatCsvCell(log.estimated1RM ?? ''),
        formatCsvCell(log.workoutName),
        formatCsvCell(log.programName),
        formatCsvCell(log.cleanNote ?? ''),
      ].join(',')
    );
  }

  return `\uFEFF${rows.join('\n')}`;
}

export function buildDetailedExportJson(
  logs: DetailedExportLog[],
  filters: ExportFilterOptions = {}
): DetailedExportJsonPayload {
  const summaryByExercise = buildExerciseExportSummary(logs);
  const totalSets = logs.reduce((s, r) => s + r.sets, 0);
  const totalReps = logs.reduce((s, r) => s + r.sets * r.reps, 0);
  const totalVolumeKg = roundMetric(logs.reduce((s, r) => s + r.volumeKg, 0), 1);
  const totalDurationSeconds = logs.reduce((s, r) => s + (r.durationSeconds || 0), 0);

  return {
    generatedAt: new Date().toISOString(),
    filters,
    totalLogs: logs.length,
    summary: {
      uniqueExercises: summaryByExercise.length,
      totalSets,
      totalReps,
      totalVolumeKg,
      totalDurationSeconds,
    },
    summaryByExercise,
    logs,
  };
}
