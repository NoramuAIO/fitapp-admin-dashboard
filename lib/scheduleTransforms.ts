export interface ScheduleTransformResult {
  changed: boolean;
  nextWeekly: any[];
  nextOverrides: Record<string, any>;
}

export interface ScheduleDayLookupRow {
  id: number | string;
  name?: string | null;
  dayName?: string | null;
  programId?: number | null;
}

export interface ScheduleProgramLookupRow {
  id: number | string;
  name?: string | null;
}

/**
 * Resolves a program_days row's display name, preferring dayName and falling back
 * to the legacy name column when dayName is null (or vice versa on older schemas).
 */
export function resolveProgramDayDisplayName(
  day: { name?: unknown; dayName?: unknown } | null | undefined
): string {
  const dayName = typeof day?.dayName === 'string' ? day.dayName.trim() : '';
  if (dayName) return dayName;
  return typeof day?.name === 'string' ? day.name.trim() : '';
}

/**
 * Enriches weekly schedule and date override entries with live workout/program names,
 * and prunes only references whose IDs no longer exist in the backing lookup tables.
 */
export function applyScheduleNameLookup(
  schedule: { weeklySchedule: any[]; overrides: Record<string, any> },
  options: {
    workoutIds: Iterable<number>;
    programIds: Iterable<number>;
    daysData: ScheduleDayLookupRow[];
    progsData: ScheduleProgramLookupRow[];
    pruneMissing: boolean;
  }
): {
  weeklySchedule: any[];
  overrides: Record<string, any>;
} {
  const existingDayIds = new Set<number>();
  const dayMap = new Map<number, { name: string; programId?: number | null }>();
  for (const d of options.daysData || []) {
    const id = Number(d?.id);
    if (!Number.isFinite(id) || id <= 0) continue;
    existingDayIds.add(id);
    const resolved = resolveProgramDayDisplayName(d);
    if (resolved) {
      dayMap.set(id, { name: resolved, programId: d.programId ?? null });
    }
  }

  const existingProgramIds = new Set<number>();
  const progMap = new Map<number, string>();
  for (const p of options.progsData || []) {
    const id = Number(p?.id);
    if (!Number.isFinite(id) || id <= 0) continue;
    existingProgramIds.add(id);
    const resolved = String(p?.name || '').trim();
    if (resolved) {
      progMap.set(id, resolved);
    }
  }

  let nextWeekly = Array.isArray(schedule.weeklySchedule) ? schedule.weeklySchedule : [];
  let nextOverrides: Record<string, any> =
    schedule.overrides && typeof schedule.overrides === 'object' ? schedule.overrides : {};

  if (options.pruneMissing) {
    const missingWorkoutIds = Array.from(options.workoutIds).filter((id) => !existingDayIds.has(id));
    const missingProgramIds = Array.from(options.programIds).filter((id) => !existingProgramIds.has(id));

    if (missingWorkoutIds.length > 0) {
      const pruned = transformScheduleOnWorkoutsOrProgramRemoved(nextWeekly, nextOverrides, {
        deletedWorkoutIds: missingWorkoutIds,
      });
      nextWeekly = pruned.nextWeekly;
      nextOverrides = pruned.nextOverrides;
    }
    for (const pid of missingProgramIds) {
      const pruned = transformScheduleOnWorkoutsOrProgramRemoved(nextWeekly, nextOverrides, {
        deletedProgramId: pid,
      });
      nextWeekly = pruned.nextWeekly;
      nextOverrides = pruned.nextOverrides;
    }
  }

  const weeklySchedule = nextWeekly.map((day) => ({
    ...day,
    workouts: (Array.isArray(day?.workouts) ? day.workouts : []).map((w: any) => {
      const liveDay = w?.workoutId ? dayMap.get(Number(w.workoutId)) : undefined;
      const pid = w?.programId ?? liveDay?.programId ?? null;
      const liveProgName = pid ? progMap.get(Number(pid)) : undefined;
      return {
        ...w,
        workoutName: liveDay?.name || w?.workoutName,
        programId: pid,
        programName: liveProgName || w?.programName || null,
      };
    }),
  }));

  const overrides: Record<string, any> = {};
  for (const [k, ov] of Object.entries<any>(nextOverrides)) {
    if (!ov || ov.isRestDay) {
      overrides[k] = ov;
      continue;
    }
    const liveDay = ov.workoutId ? dayMap.get(Number(ov.workoutId)) : undefined;
    const pid = ov.programId ?? liveDay?.programId ?? null;
    const liveProgName = pid ? progMap.get(Number(pid)) : undefined;
    overrides[k] = {
      ...ov,
      workoutName: liveDay?.name || ov.workoutName || null,
      programId: pid,
      programName: liveProgName || ov.programName || null,
    };
  }

  return { weeklySchedule, overrides };
}

/**
 * Normalizes a program_days write payload so missing legacy columns ("name")
 * or NULL values on NOT NULL "dayNumber" never fail Postgres writes.
 */
export function sanitizeProgramDayWritePayload(input: {
  dayName?: string | null;
  dayNumber?: number | null;
  orderIndex?: number | null;
}): Record<string, any> {
  const payload: Record<string, any> = {};
  if (input.dayName !== undefined && input.dayName !== null) {
    const clean = String(input.dayName).trim();
    if (clean) payload.dayName = clean;
  }
  if (
    input.dayNumber !== undefined &&
    input.dayNumber !== null &&
    Number.isInteger(Number(input.dayNumber)) &&
    Number(input.dayNumber) > 0
  ) {
    payload.dayNumber = Number(input.dayNumber);
  }
  if (input.orderIndex !== undefined && input.orderIndex !== null && Number.isFinite(Number(input.orderIndex))) {
    payload.orderIndex = Number(input.orderIndex);
  }
  return payload;
}

export function transformScheduleOnWorkoutRename(
  weeklyInput: any[],
  overridesInput: Record<string, any>,
  workoutId: number,
  cleanName: string
): ScheduleTransformResult {
  let changed = false;
  const nextWeekly = (Array.isArray(weeklyInput) ? weeklyInput : []).map((day: any) => ({
    ...day,
    workouts: Array.isArray(day?.workouts)
      ? day.workouts.map((w: any) => {
          if (Number(w?.workoutId) === workoutId && w?.workoutName !== cleanName) {
            changed = true;
            return { ...w, workoutName: cleanName };
          }
          return w;
        })
      : [],
  }));

  const nextOverrides =
    overridesInput && typeof overridesInput === 'object' ? { ...overridesInput } : {};
  for (const [k, ov] of Object.entries<any>(nextOverrides)) {
    if (ov && !ov.isRestDay && Number(ov.workoutId) === workoutId && ov.workoutName !== cleanName) {
      changed = true;
      nextOverrides[k] = { ...ov, workoutName: cleanName };
    }
  }

  return { changed, nextWeekly, nextOverrides };
}

export function transformScheduleOnWorkoutsOrProgramRemoved(
  weeklyInput: any[],
  overridesInput: Record<string, any>,
  criteria: { deletedWorkoutIds?: number[]; deletedProgramId?: number | null }
): ScheduleTransformResult {
  const workoutIdSet = new Set(
    (criteria.deletedWorkoutIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0)
  );
  const deletedProgramId =
    criteria.deletedProgramId && Number.isFinite(Number(criteria.deletedProgramId))
      ? Number(criteria.deletedProgramId)
      : null;

  if (workoutIdSet.size === 0 && !deletedProgramId) {
    return {
      changed: false,
      nextWeekly: Array.isArray(weeklyInput) ? weeklyInput : [],
      nextOverrides: overridesInput && typeof overridesInput === 'object' ? overridesInput : {},
    };
  }

  const matchesDeleted = (item: any) => {
    if (!item || typeof item !== 'object') return false;
    const wid = Number(item.workoutId);
    const pid = Number(item.programId);
    if (workoutIdSet.size > 0 && Number.isFinite(wid) && workoutIdSet.has(wid)) return true;
    if (deletedProgramId && Number.isFinite(pid) && pid === deletedProgramId) return true;
    return false;
  };

  let changed = false;
  const nextWeekly = (Array.isArray(weeklyInput) ? weeklyInput : []).map((day: any) => {
    const prevWorkouts = Array.isArray(day?.workouts) ? day.workouts : [];
    const filtered = prevWorkouts.filter((w: any) => !matchesDeleted(w));
    if (filtered.length !== prevWorkouts.length) {
      changed = true;
      const isRestDay = filtered.length === 0 ? true : Boolean(day?.isRestDay);
      const isAlternating = !isRestDay && filtered.length > 1 && Boolean(day?.isAlternating);
      return {
        ...day,
        isRestDay,
        isAlternating,
        workouts: filtered,
      };
    }
    return day;
  });

  const nextOverrides: Record<string, any> =
    overridesInput && typeof overridesInput === 'object' ? { ...overridesInput } : {};
  for (const [k, ov] of Object.entries<any>(nextOverrides)) {
    if (ov && !ov.isRestDay && matchesDeleted(ov)) {
      changed = true;
      delete nextOverrides[k];
    }
  }

  return { changed, nextWeekly, nextOverrides };
}
