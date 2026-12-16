import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUserSchedule,
  resolveCalendarDay,
  calculateWeeklyAdherence,
  getSmartTodayAndNextRecommendation,
  REST_DAY_LABEL,
} from '../lib/workoutSchedule';

test('resolveCalendarDay treats a completed day overridden as Dinlenme Günü as rest rather than completed', () => {
  const schedule = normalizeUserSchedule({
    weeklySchedule: [
      {
        dayOfWeek: 1,
        isRestDay: false,
        isAlternating: false,
        workouts: [{ workoutId: 10, programId: 4, workoutName: 'Göğüs', programName: 'PPL' }],
      },
      {
        dayOfWeek: 2,
        isRestDay: false,
        isAlternating: false,
        workouts: [{ workoutId: 20, programId: 4, workoutName: 'Bacak', programName: 'PPL' }],
      },
    ],
    overrides: {
      '2026-12-14': {
        date: '2026-12-14',
        isRestDay: true,
        workoutName: REST_DAY_LABEL,
      },
    },
  });

  // Admin API snake_case session format
  const sessions = [
    {
      id: 501,
      program_id: 4,
      workout_id: 10,
      workout_name: 'Göğüs',
      program_name: 'PPL',
      start_time: '2026-12-14T09:00:00',
      startTime: '2026-12-14T09:00:00',
      duration: '40 dk',
      category: 'workout',
    },
  ];

  const todayResolved = resolveCalendarDay('2026-12-14', schedule, sessions, [], '2026-12-14');
  assert.equal(todayResolved.isOverride, true);
  assert.equal(todayResolved.isRestDay, true);
  assert.equal(todayResolved.plannedWorkout, null);
  assert.equal(todayResolved.status, 'today_rest');
  assert.equal(todayResolved.statusLabel, REST_DAY_LABEL);
  assert.equal(todayResolved.completedSessions.length, 1);

  const pastResolved = resolveCalendarDay('2026-12-14', schedule, sessions, [], '2026-12-16');
  assert.equal(pastResolved.status, 'rest');
  assert.equal(pastResolved.statusLabel, REST_DAY_LABEL);

  const adherence = calculateWeeklyAdherence('2026-12-14', schedule, sessions);
  assert.equal(adherence.plannedCount, 1);
  assert.equal(adherence.completedCount, 0);

  const smart = getSmartTodayAndNextRecommendation('2026-12-14', schedule, sessions);
  assert.equal(smart.todayDay.status, 'today_rest');
  assert.equal(smart.nextWorkout?.workoutName, 'Bacak');
  assert.equal(smart.nextWorkoutDayLabel, 'Yarın');
  assert.match(smart.recommendationReason, /dinlenme günü/i);
});

test('resolveCalendarDay marks a completed day overridden with a different workout as uncompleted until that workout is done', () => {
  const schedule = normalizeUserSchedule({
    weeklySchedule: [
      {
        dayOfWeek: 1,
        isRestDay: false,
        isAlternating: false,
        workouts: [{ workoutId: 10, programId: 4, workoutName: 'Göğüs', programName: 'PPL' }],
      },
      {
        dayOfWeek: 2,
        isRestDay: false,
        isAlternating: false,
        workouts: [{ workoutId: 30, programId: 4, workoutName: 'Sırt', programName: 'PPL' }],
      },
    ],
    overrides: {
      '2026-12-14': {
        date: '2026-12-14',
        isRestDay: false,
        workoutId: 20,
        programId: 4,
        workoutName: 'Bacak',
        programName: 'PPL',
      },
    },
  });

  const morningChestOnly = [
    {
      id: 601,
      program_id: 4,
      workout_id: 10,
      workout_name: 'Göğüs',
      program_name: 'PPL',
      startTime: '2026-12-14T08:30:00',
      duration: '45 dk',
      category: 'workout',
    },
  ];

  const todayResolved = resolveCalendarDay('2026-12-14', schedule, morningChestOnly, [], '2026-12-14');
  assert.equal(todayResolved.isOverride, true);
  assert.equal(todayResolved.isRestDay, false);
  assert.equal(todayResolved.plannedWorkout?.workoutName, 'Bacak');
  assert.equal(todayResolved.status, 'today_planned');
  assert.equal(todayResolved.statusLabel, 'Bugünün Planı');

  const pastResolved = resolveCalendarDay('2026-12-14', schedule, morningChestOnly, [], '2026-12-15');
  assert.equal(pastResolved.status, 'missed');
  assert.equal(pastResolved.statusLabel, 'Tamamlanmadı');

  const adherenceBefore = calculateWeeklyAdherence('2026-12-14', schedule, morningChestOnly);
  assert.equal(adherenceBefore.plannedCount, 2);
  assert.equal(adherenceBefore.completedCount, 0);

  const smartBefore = getSmartTodayAndNextRecommendation('2026-12-14', schedule, morningChestOnly);
  assert.equal(smartBefore.nextWorkout?.workoutName, 'Bacak');
  assert.equal(smartBefore.nextWorkoutDayLabel, 'Bugün');

  const afterDoingLegs = [
    ...morningChestOnly,
    {
      id: 602,
      program_id: 4,
      workout_id: 20,
      workout_name: 'Bacak',
      program_name: 'PPL',
      startTime: '2026-12-14T18:30:00',
      duration: '50 dk',
      category: 'workout',
    },
  ];
  const completedResolved = resolveCalendarDay('2026-12-14', schedule, afterDoingLegs, [], '2026-12-14');
  assert.equal(completedResolved.status, 'completed');
  assert.equal(completedResolved.statusLabel, 'Tamamlandı');
});

test('resolveCalendarDay still marks non-overridden default rest days with completed sessions as completed', () => {
  const emptySchedule = normalizeUserSchedule(null, 7);
  const sessions = [
    {
      id: 701,
      program_id: 4,
      workout_id: 10,
      workout_name: 'Göğüs',
      startTime: '2026-12-14T09:00:00',
      duration: '35 dk',
      category: 'workout',
    },
  ];
  const resolved = resolveCalendarDay('2026-12-14', emptySchedule, sessions, [], '2026-12-14');
  assert.equal(resolved.isOverride, false);
  assert.equal(resolved.status, 'completed');
});

test('resolveCalendarDay does not double-count completions past midnight onto the following day', () => {
  const schedule = normalizeUserSchedule(null, 7);
  const sessions = [
    {
      id: 801,
      programId: 4,
      workoutId: 10,
      workoutName: 'Göğüs',
      startTime: '2026-12-14T23:50:00+03:00',
      duration: '30 dk',
      category: 'workout',
    },
  ];
  const completions = [
    {
      id: 9001,
      sessionId: 801,
      exerciseId: 11,
      sets: 3,
      reps: 10,
      weight: 80,
      completedAt: '2026-12-15T00:05:00+03:00',
    },
  ];

  const dec14 = resolveCalendarDay('2026-12-14', schedule, sessions, completions, '2026-12-15');
  const dec15 = resolveCalendarDay('2026-12-15', schedule, sessions, completions, '2026-12-15');

  assert.equal(dec14.status, 'completed');
  assert.equal(dec14.totalVolumeKg, 2400);
  assert.equal(dec15.status, 'today_rest');
  assert.equal(dec15.totalSets, 0);
  assert.equal(dec15.totalVolumeKg, 0);
});
