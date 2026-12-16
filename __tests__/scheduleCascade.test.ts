import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyScheduleNameLookup,
  resolveProgramDayDisplayName,
  transformScheduleOnWorkoutsOrProgramRemoved,
  transformScheduleOnWorkoutRename,
  sanitizeProgramDayWritePayload,
} from '../lib/scheduleTransforms';

test('transformScheduleOnWorkoutsOrProgramRemoved cleans deleted workouts and program references from weekly schedule and overrides', () => {
  const weeklySchedule = [
    {
      dayOfWeek: 1,
      isRestDay: false,
      isAlternating: false,
      workouts: [{ workoutId: 101, programId: 10, workoutName: 'Göğüs', programName: 'PPL' }],
    },
    {
      dayOfWeek: 2,
      isRestDay: false,
      isAlternating: true,
      workouts: [
        { workoutId: 101, programId: 10, workoutName: 'Göğüs', programName: 'PPL' },
        { workoutId: 102, programId: 10, workoutName: 'Sırt', programName: 'PPL' },
      ],
    },
    {
      dayOfWeek: 3,
      isRestDay: false,
      isAlternating: false,
      workouts: [{ workoutId: 201, programId: 20, workoutName: 'Kardiyo', programName: 'Kondisyon' }],
    },
  ];

  const overrides = {
    '2026-12-14': {
      date: '2026-12-14',
      isRestDay: false,
      workoutId: 101,
      programId: 10,
      workoutName: 'Göğüs',
      programName: 'PPL',
    },
    '2026-12-15': {
      date: '2026-12-15',
      isRestDay: true,
      workoutName: 'Dinlenme Günü',
    },
  };

  const singleDelete = transformScheduleOnWorkoutsOrProgramRemoved(weeklySchedule, overrides, {
    deletedWorkoutIds: [101],
  });

  assert.equal(singleDelete.changed, true);
  // Day 1 becomes Rest Day when its only workout is deleted
  assert.equal(singleDelete.nextWeekly[0].workouts.length, 0);
  assert.equal(singleDelete.nextWeekly[0].isRestDay, true);
  assert.equal(singleDelete.nextWeekly[0].isAlternating, false);
  // Day 2 shrinks to 1 workout and turns off isAlternating
  assert.equal(singleDelete.nextWeekly[1].workouts.length, 1);
  assert.equal(singleDelete.nextWeekly[1].workouts[0].workoutId, 102);
  assert.equal(singleDelete.nextWeekly[1].isAlternating, false);
  // Day 3 untouched
  assert.equal(singleDelete.nextWeekly[2].workouts.length, 1);
  // Workout override removed, Rest override kept
  assert.equal(singleDelete.nextOverrides['2026-12-14'], undefined);
  assert.equal(singleDelete.nextOverrides['2026-12-15']?.isRestDay, true);

  // Deleting entire program 10 removes remaining workout 102
  const progDelete = transformScheduleOnWorkoutsOrProgramRemoved(
    singleDelete.nextWeekly,
    singleDelete.nextOverrides,
    { deletedProgramId: 10 }
  );
  assert.equal(progDelete.changed, true);
  assert.equal(progDelete.nextWeekly[1].workouts.length, 0);
  assert.equal(progDelete.nextWeekly[1].isRestDay, true);
  assert.equal(progDelete.nextWeekly[2].workouts.length, 1);
});

test('transformScheduleOnWorkoutRename propagates renamed workout across weekly and override entries', () => {
  const res = transformScheduleOnWorkoutRename(
    [
      {
        dayOfWeek: 1,
        isRestDay: false,
        isAlternating: false,
        workouts: [{ workoutId: 101, programId: 10, workoutName: 'Eski Ad' }],
      },
    ],
    {
      '2026-12-16': {
        date: '2026-12-16',
        isRestDay: false,
        workoutId: 101,
        workoutName: 'Eski Ad',
      },
    },
    101,
    'Yeni Ad'
  );

  assert.equal(res.changed, true);
  assert.equal(res.nextWeekly[0].workouts[0].workoutName, 'Yeni Ad');
  assert.equal(res.nextOverrides['2026-12-16'].workoutName, 'Yeni Ad');
});

test('sanitizeProgramDayWritePayload uses dayName without nonexistent name column or null dayNumber', () => {
  const payload = sanitizeProgramDayWritePayload({
    dayName: 'Üst Vücut',
    dayNumber: null,
    orderIndex: 2,
  });

  assert.equal('name' in payload, false);
  assert.equal(payload.dayName, 'Üst Vücut');
  assert.equal('dayNumber' in payload, false);
  assert.equal(payload.orderIndex, 2);
});

test('resolveProgramDayDisplayName falls back to legacy name column when dayName is null', () => {
  assert.equal(
    resolveProgramDayDisplayName({
      name: '1. ANTRENMAN: ÜST GÖĞÜS / İTİŞ (Salı & Dönüşümlü Pazar)',
      dayName: null,
    }),
    '1. ANTRENMAN: ÜST GÖĞÜS / İTİŞ (Salı & Dönüşümlü Pazar)'
  );
  assert.equal(
    resolveProgramDayDisplayName({
      name: 'Eski Ad',
      dayName: 'Yeni Ad',
    }),
    'Yeni Ad'
  );
  assert.equal(resolveProgramDayDisplayName({ name: '   ', dayName: null }), '');
});

test('applyScheduleNameLookup keeps legacy workouts (dayName: null) and blank existing rows while only pruning genuinely deleted IDs', () => {
  const schedule = {
    weeklySchedule: [
      {
        dayOfWeek: 1,
        isRestDay: false,
        isAlternating: false,
        workouts: [{ workoutId: 25, programId: 42, workoutName: 'Eski' }],
      },
      {
        dayOfWeek: 5,
        isRestDay: false,
        isAlternating: false,
        note: '20.15 Crunch',
        workouts: [{ workoutId: 25, programId: 42, workoutName: 'Eski' }],
      },
      {
        dayOfWeek: 6,
        isRestDay: false,
        isAlternating: false,
        workouts: [{ workoutId: 99, programId: 42, workoutName: 'Mevcut İsimsiz' }],
      },
      {
        dayOfWeek: 4,
        isRestDay: false,
        isAlternating: false,
        workouts: [{ workoutId: 777, programId: 42, workoutName: 'Silinmiş Antrenman' }],
      },
    ],
    overrides: {
      '2026-12-16': {
        date: '2026-12-16',
        isRestDay: false,
        workoutId: 23,
        programId: 42,
        workoutName: null,
      },
      '2026-12-17': {
        date: '2026-12-17',
        isRestDay: false,
        workoutId: 777,
        programId: 42,
        workoutName: 'Silinmiş Antrenman',
      },
    },
  };

  const result = applyScheduleNameLookup(schedule, {
    workoutIds: [23, 25, 99, 777],
    programIds: [42],
    daysData: [
      {
        id: 23,
        name: '1. ANTRENMAN: ÜST GÖĞÜS / İTİŞ (Salı & Dönüşümlü Pazar)',
        dayName: null,
        programId: 42,
      },
      {
        id: 25,
        name: '3. ANTRENMAN: BACAK (Pazartesi & Cuma)',
        dayName: null,
        programId: 42,
      },
      {
        id: 99,
        name: '',
        dayName: null,
        programId: 42,
      },
    ],
    progsData: [{ id: 42, name: 'SQ Program' }],
    pruneMissing: true,
  });

  // Monday & Friday preserve workout 25 with resolved legacy name and note
  assert.equal(result.weeklySchedule[0].isRestDay, false);
  assert.equal(
    result.weeklySchedule[0].workouts[0].workoutName,
    '3. ANTRENMAN: BACAK (Pazartesi & Cuma)'
  );
  assert.equal(result.weeklySchedule[0].workouts[0].programName, 'SQ Program');
  assert.equal(result.weeklySchedule[1].note, '20.15 Crunch');

  // Existing row id=99 with empty name MUST NOT be falsely pruned as deleted
  assert.equal(result.weeklySchedule[2].isRestDay, false);
  assert.equal(result.weeklySchedule[2].workouts[0].workoutName, 'Mevcut İsimsiz');

  // Genuinely missing id=777 is pruned from both weekly schedule and overrides
  assert.equal(result.weeklySchedule[3].isRestDay, true);
  assert.equal(result.weeklySchedule[3].workouts.length, 0);
  assert.equal(result.overrides['2026-12-17'], undefined);

  // Override referencing id=23 (dayName: null, name populated) survives and resolves name
  assert.equal(result.overrides['2026-12-16']?.isRestDay, false);
  assert.equal(
    result.overrides['2026-12-16']?.workoutName,
    '1. ANTRENMAN: ÜST GÖĞÜS / İTİŞ (Salı & Dönüşümlü Pazar)'
  );

  // When pruneMissing is false (lookup query failed), even missing IDs are NOT pruned
  const failedLookup = applyScheduleNameLookup(schedule, {
    workoutIds: [23, 25, 99, 777],
    programIds: [42],
    daysData: [],
    progsData: [],
    pruneMissing: false,
  });
  assert.equal(failedLookup.weeklySchedule[3].workouts.length, 1);
  assert.equal(failedLookup.overrides['2026-12-17']?.workoutId, 777);
});
