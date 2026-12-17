import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDetailedExportJson,
  classifyEquipmentType,
  extractRirAndCleanNote,
  filterExportLogs,
  formatDetailedExportCsv,
  formatDetailedExportTxt,
  normalizeExportRecords,
} from '../lib/analyticsExport';
import { buildActivitySeries } from '../lib/fitnessCalculations';

test('classifyEquipmentType distinguishes machine, dumbbell, barbell, cable, and bodyweight exercises', () => {
  assert.equal(classifyEquipmentType('Dumbbell Pullover'), 'dumbbell');
  assert.equal(classifyEquipmentType('Hammer Curl'), 'dumbbell');
  assert.equal(classifyEquipmentType('Incline Chest Press Machine'), 'machine');
  assert.equal(classifyEquipmentType('Lever Reverse T-Bar Row'), 'machine');
  assert.equal(classifyEquipmentType('Pec Deck Fly'), 'machine');
  assert.equal(classifyEquipmentType('Lat Pulldown'), 'machine');
  assert.equal(classifyEquipmentType('Barbell Curl'), 'barbell');
  assert.equal(classifyEquipmentType('Seated Cable Row'), 'cable');
  assert.equal(classifyEquipmentType('Triceps Push-down'), 'cable');
  assert.equal(classifyEquipmentType('Crunches'), 'bodyweight');
});

test('extractRirAndCleanNote keeps latest RIR and strips snowballed RIR and duration tags', () => {
  assert.deepEqual(extractRirAndCleanNote('[RIR: 2] [RIR: 2] [RIR: 1] RIR: 1'), {
    rir: '1',
    cleanNote: null,
  });
  assert.deepEqual(
    extractRirAndCleanNote('[RIR: 2] [Süre: 45 sn] Koltuk ayarı 4, RIR: 0'),
    {
      rir: '0',
      cleanNote: 'Koltuk ayarı 4',
    }
  );
  assert.deepEqual(extractRirAndCleanNote('Bar takıldı', '3+'), {
    rir: '3+',
    cleanNote: 'Bar takıldı',
  });
});

test('filterExportLogs, TXT report, CSV, and JSON produce detailed per-exercise logs with formula-safe escaping', () => {
  const rawCompletions = [
    {
      id: 311,
      userId: 7,
      sessionId: 86,
      exerciseId: 1456,
      sets: 3,
      reps: 15,
      weight: 12.5,
      notes: '[RIR: 2] RIR: 1',
      completedAt: '2026-12-17T16:27:25.145Z',
      exercises: { id: 1456, name: 'Dumbbell Pullover', muscleGroup: 'Sırt', tracking_type: 'weight_reps' },
      users: { id: 7, name: 'Mustafa' },
      workoutName: '2. ANTRENMAN: SIRT / ÇEKİŞ',
      programName: 'SQ Program',
    },
    {
      id: 312,
      userId: 7,
      sessionId: 86,
      exerciseId: 1430,
      sets: 4,
      reps: 8,
      weight: 30,
      notes: '=HYPERLINK("bad") · Koltuk 3 · RIR: 2',
      completedAt: '2026-12-17T16:36:58.2Z',
      exercises: { id: 1430, name: 'Rear Delt Fly Machine', muscleGroup: 'Omuz', tracking_type: 'weight_reps' },
      users: { id: 7, name: 'Mustafa' },
      workoutName: '2. ANTRENMAN: SIRT / ÇEKİŞ',
      programName: 'SQ Program',
    },
    {
      id: 301,
      userId: 7,
      sessionId: 84,
      exerciseId: 1441,
      sets: 3,
      reps: 0,
      weight: null,
      duration_seconds: 135,
      notes: null,
      completedAt: '2026-12-15T17:14:30.8Z',
      exercises: { id: 1441, name: 'Dead Hang', muscleGroup: 'Sırt', tracking_type: 'sets_duration' },
      users: { id: 7, name: 'Mustafa' },
      workoutName: '3. ANTRENMAN: BACAK',
      programName: 'SQ Program',
    },
  ];

  const normalized = normalizeExportRecords(rawCompletions);
  assert.equal(normalized.length, 3);
  assert.equal(normalized[0].exerciseName, 'Rear Delt Fly Machine');
  assert.equal(normalized[0].equipment, 'machine');

  const dumbbellRow = normalized.find((r) => r.exerciseName === 'Dumbbell Pullover');
  assert.equal(dumbbellRow?.equipment, 'dumbbell');
  assert.equal(dumbbellRow?.rir, '1');
  assert.equal(dumbbellRow?.volumeKg, 562.5);

  const onlyDumbbells = filterExportLogs(normalized, { equipment: 'dumbbell' });
  assert.equal(onlyDumbbells.length, 1);
  assert.equal(onlyDumbbells[0].exerciseName, 'Dumbbell Pullover');

  const onlyMachines = filterExportLogs(normalized, { equipment: 'machine' });
  assert.equal(onlyMachines.length, 1);
  assert.equal(onlyMachines[0].exerciseName, 'Rear Delt Fly Machine');

  const txt = formatDetailedExportTxt(onlyDumbbells, { equipment: 'dumbbell' });
  assert.match(txt, /DUMBBELL PULLOVER/i);
  assert.match(txt, /12\.5 kg/);
  assert.match(txt, /3 set × 15 tekrar/);
  assert.match(txt, /RIR: 1/);

  const csv = formatDetailedExportCsv(onlyMachines);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.match(csv, /Rear Delt Fly Machine/);
  assert.match(csv, /"'=HYPERLINK\(""bad""\) · Koltuk 3"/);
  assert.match(csv, /"30","4","8","","2","960","38"/);

  const json = buildDetailedExportJson(normalized, { equipment: 'all' });
  assert.equal(json.totalLogs, 3);
  assert.equal(json.summaryByExercise.length, 3);
  const deadHangRow = json.logs.find((r) => r.exerciseName === 'Dead Hang');
  assert.equal(deadHangRow?.durationLabel, '2 dk 15 sn');
});

test('buildActivitySeries builds daily (7d, 1m) and monthly (1y, all) buckets in Europe/Istanbul', () => {
  const sessions = [
    { id: 1, startTime: '2026-12-17T15:40:34.000Z', category: 'workout', duration: '60 dk' },
    { id: 2, startTime: '2026-11-10T15:00:00.000Z', category: 'workout', duration: '45 dk' },
    { id: 3, startTime: '2025-06-05T15:00:00.000Z', category: 'workout', duration: '50 dk' },
  ];
  const completions = [
    { id: 10, sessionId: 1, sets: 3, reps: 15, weight: 20, completedAt: '2026-12-17T16:00:00.000Z' },
    { id: 11, sessionId: 2, sets: 3, reps: 10, weight: 10, completedAt: '2026-11-10T15:30:00.000Z' },
    { id: 12, sessionId: 3, sets: 4, reps: 10, weight: 15, completedAt: '2025-06-05T15:30:00.000Z' },
  ];

  const week = buildActivitySeries(sessions, completions, '7d', '2026-12-17');
  assert.equal(week.length, 7);
  assert.equal(week[6].key, '2026-12-17');
  assert.equal(week[6].count, 1);
  assert.equal(week[6].volume, 900);

  const month = buildActivitySeries(sessions, completions, '1m', '2026-12-17');
  assert.equal(month.length, 30);
  assert.equal(month[month.length - 1].count, 1);

  const year = buildActivitySeries(sessions, completions, '1y', '2026-12-17');
  assert.equal(year.length, 12);
  assert.equal(year[year.length - 1].key, '2026-12');
  const novBucket = year.find((b) => b.key === '2026-11');
  assert.equal(novBucket?.count, 1);
  assert.equal(novBucket?.volume, 300);

  const all = buildActivitySeries(sessions, completions, 'all', '2026-12-17');
  assert.equal(all[0].key, '2025-06');
  assert.equal(all[all.length - 1].key, '2026-12');
  assert.equal(all[0].volume, 600);
});
