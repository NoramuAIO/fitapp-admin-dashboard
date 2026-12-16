import { supabase } from './supabase';
import { isMissingColumnError, prepareExerciseWritePayload } from './exerciseApiHelpers';
import {
  ScheduleDayLookupRow,
  ScheduleTransformResult,
  sanitizeProgramDayWritePayload,
  transformScheduleOnWorkoutRename,
  transformScheduleOnWorkoutsOrProgramRemoved,
} from './scheduleTransforms';

export {
  sanitizeProgramDayWritePayload,
  transformScheduleOnWorkoutRename,
  transformScheduleOnWorkoutsOrProgramRemoved,
};
export type { ScheduleTransformResult };

export async function insertProgramDaySafe(input: {
  programId: number;
  dayName: string;
  dayNumber?: number | null;
  orderIndex?: number;
}) {
  const cleanName = String(input.dayName || '').trim();
  const basePayload = {
    programId: input.programId,
    dayName: cleanName,
    dayNumber: input.dayNumber && input.dayNumber > 0 ? input.dayNumber : 1,
    orderIndex: Number.isFinite(Number(input.orderIndex)) ? Number(input.orderIndex) : 0,
  };

  let { data, error } = await supabase
    .from('program_days')
    .insert([{ ...basePayload, name: cleanName }])
    .select()
    .single();

  if (error && /name|dayName/i.test(String(error.message || ''))) {
    const retry = await supabase.from('program_days').insert([basePayload]).select().single();
    data = retry.data;
    error = retry.error;
  }

  return { data, error };
}

export async function updateProgramDaySafe(
  id: number,
  input: {
    dayName?: string | null;
    dayNumber?: number | null;
    orderIndex?: number | null;
  }
) {
  const basePayload = sanitizeProgramDayWritePayload(input);
  const withLegacyName =
    basePayload.dayName !== undefined ? { ...basePayload, name: basePayload.dayName } : basePayload;

  let { data, error } = await supabase
    .from('program_days')
    .update(withLegacyName)
    .eq('id', id)
    .select()
    .maybeSingle();

  if (error && /name|dayName/i.test(String(error.message || ''))) {
    const retry = await supabase
      .from('program_days')
      .update(basePayload)
      .eq('id', id)
      .select()
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  return { data, error };
}

async function propagateScheduleTransform(
  transform: (weeklyInput: any[], overridesInput: Record<string, any>) => ScheduleTransformResult
): Promise<void> {
  try {
    const [{ data: schedules }, { data: fallbackWidgets }] = await Promise.all([
      supabase.from('workout_schedules').select('*'),
      supabase.from('custom_widgets').select('*').eq('widget_type', 'workout_schedule_data'),
    ]);

    for (const row of schedules || []) {
      const { changed, nextWeekly, nextOverrides } = transform(row.weeklySchedule, row.overrides);
      if (changed) {
        await supabase
          .from('workout_schedules')
          .update({
            weeklySchedule: nextWeekly,
            overrides: nextOverrides,
            updatedAt: new Date().toISOString(),
          })
          .eq('id', row.id);
      }
    }

    for (const fw of fallbackWidgets || []) {
      if (!fw.custom_content) continue;
      let parsed: any = null;
      try {
        parsed = JSON.parse(fw.custom_content);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object') continue;
      const { changed, nextWeekly, nextOverrides } = transform(parsed.weeklySchedule, parsed.overrides);
      if (changed) {
        await supabase
          .from('custom_widgets')
          .update({
            custom_content: JSON.stringify({
              ...parsed,
              weeklySchedule: nextWeekly,
              overrides: nextOverrides,
              updatedAt: new Date().toISOString(),
            }),
          })
          .eq('id', fw.id);
      }
    }
  } catch (syncErr) {
    console.warn('Could not propagate schedule update:', syncErr);
  }
}

export async function propagateRenamedWorkoutToSchedules(
  workoutId: number,
  cleanName: string
): Promise<void> {
  await propagateScheduleTransform((w, o) =>
    transformScheduleOnWorkoutRename(w, o, workoutId, cleanName)
  );
}

export async function pruneDeletedWorkoutsFromSchedules(criteria: {
  deletedWorkoutIds?: number[];
  deletedProgramId?: number | null;
}): Promise<void> {
  await propagateScheduleTransform((w, o) =>
    transformScheduleOnWorkoutsOrProgramRemoved(w, o, criteria)
  );
}

/**
 * Ensures exercises imported under a program are linked to an actual program_day row
 * so mobile and web workout queries load them cleanly.
 */
export async function resolveOrCreateImportDayId(programId: number | null): Promise<number | null> {
  if (!programId || !Number.isFinite(programId) || programId <= 0) return null;
  const { data: existingDay } = await supabase
    .from('program_days')
    .select('id')
    .eq('programId', programId)
    .order('orderIndex', { ascending: true })
    .order('dayNumber', { ascending: true })
    .order('id', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (existingDay?.id) return Number(existingDay.id);

  const { data: createdDay, error } = await insertProgramDaySafe({
    programId,
    dayName: '1. Gün',
    dayNumber: 1,
    orderIndex: 0,
  });
  if (error || !createdDay?.id) return null;
  return Number(createdDay.id);
}

/**
 * Inserts one or more exercise rows with tracking_type/duration_seconds metadata,
 * falling back cleanly if the backing schema lacks the newer tracking columns.
 */
export async function insertExercisesSafe(
  rows: Array<{
    dayId?: number | null;
    programId?: number | null;
    name: string;
    sets?: any;
    reps?: any;
    duration?: any;
    trackingType?: any;
    tracking_type?: any;
    durationSeconds?: any;
    duration_seconds?: any;
    description?: string | null;
    imageUrl?: string | null;
    muscleGroup?: string | null;
    orderIndex?: number | null;
  }>
) {
  if (!Array.isArray(rows) || rows.length === 0) return { error: null };

  const fullRows = rows.map((row, idx) => {
    const prepared = prepareExerciseWritePayload({
      name: row.name,
      sets: row.sets,
      reps: row.reps,
      duration: row.duration,
      trackingType: row.trackingType,
      tracking_type: row.tracking_type,
      durationSeconds: row.durationSeconds,
      duration_seconds: row.duration_seconds,
      muscleGroup: row.muscleGroup,
    });
    return {
      dayId: row.dayId ?? null,
      programId: row.programId ?? null,
      name: String(row.name || '').trim(),
      sets: prepared.sets,
      reps: prepared.reps,
      duration: prepared.duration,
      tracking_type: prepared.trackingType,
      duration_seconds: prepared.durationSeconds,
      description: row.description || null,
      imageUrl: row.imageUrl || null,
      muscleGroup: row.muscleGroup || null,
      orderIndex: row.orderIndex ?? idx,
    };
  });

  let { error } = await supabase.from('exercises').insert(fullRows);
  if (error && isMissingColumnError(error)) {
    const legacyRows = fullRows.map(({ tracking_type: _t, duration_seconds: _d, ...rest }) => rest);
    const retry = await supabase.from('exercises').insert(legacyRows);
    error = retry.error;
  }
  return { error };
}

/**
 * Queries program_days rows by ID, selecting both legacy "name" and "dayName"
 * and retrying without "name" only if the schema lacks that legacy column.
 */
export async function fetchProgramDaysByIdsSafe(ids: number[]): Promise<{
  data: ScheduleDayLookupRow[];
  error: any;
}> {
  const uniqueIds = Array.from(
    new Set((ids || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))
  );
  if (uniqueIds.length === 0) {
    return { data: [], error: null };
  }

  const first = await supabase
    .from('program_days')
    .select('id, name, dayName, programId')
    .in('id', uniqueIds);

  if (first.error && isMissingColumnError(first.error)) {
    const retry = await supabase
      .from('program_days')
      .select('id, dayName, programId')
      .in('id', uniqueIds);
    return {
      data: (retry.data as ScheduleDayLookupRow[] | null) || [],
      error: retry.error,
    };
  }

  return {
    data: (first.data as ScheduleDayLookupRow[] | null) || [],
    error: first.error,
  };
}
