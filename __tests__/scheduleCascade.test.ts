import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
