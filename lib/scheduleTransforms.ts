export interface ScheduleTransformResult {
  changed: boolean;
  nextWeekly: any[];
  nextOverrides: Record<string, any>;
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
