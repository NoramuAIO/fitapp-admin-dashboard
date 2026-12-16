import { supabase } from '@/lib/supabase';
import { NextResponse } from 'next/server';
import { enrichExerciseWithTracking, isMissingColumnError } from '@/lib/exerciseApiHelpers';
import {
  detachOrDeleteExercises,
  getAllowedProgramIdsForUser,
  parsePositiveInt,
  requireApiAuth,
} from '@/lib/apiAuth';
import {
  insertProgramDaySafe,
  propagateRenamedWorkoutToSchedules,
  pruneDeletedWorkoutsFromSchedules,
  updateProgramDaySafe,
} from '@/lib/scheduleCascade';
import { resolveProgramDayDisplayName } from '@/lib/scheduleTransforms';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

async function deleteWorkoutSafely(numericId: number) {
  const { data: exRows } = await supabase
    .from('exercises')
    .select('id')
    .eq('dayId', numericId);
  await detachOrDeleteExercises((exRows || []).map((e: any) => Number(e.id)));

  const { data, error } = await supabase
    .from('program_days')
    .delete()
    .eq('id', numericId)
    .select();

  if (error) throw error;
  await pruneDeletedWorkoutsFromSchedules({ deletedWorkoutIds: [numericId] });
  return data;
}

// GET: Tüm antremanları getir veya programId ile filtrele
export async function GET(request: Request) {
  const guard = await requireApiAuth(request);
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const rawProgramId = searchParams.get('programId');
    const programId = rawProgramId ? parsePositiveInt(rawProgramId) : null;
    if (rawProgramId && !programId) {
      return NextResponse.json({ error: 'Geçersiz programId' }, { status: 400 });
    }
    const lite = searchParams.get('lite') === '1';

    let allowedProgramIds: number[] | null = null;
    if (!guard.auth.isAdmin && guard.auth.userId) {
      allowedProgramIds = await getAllowedProgramIdsForUser(guard.auth.userId);
      if (programId && !allowedProgramIds.includes(programId)) {
        return NextResponse.json([], { headers: NO_STORE_HEADERS });
      }
      if (!programId && allowedProgramIds.length === 0) {
        return NextResponse.json([], { headers: NO_STORE_HEADERS });
      }
    }

    const runWorkoutsQuery = (selectClause: string) => {
      let query = supabase
        .from('program_days')
        .select(selectClause)
        .order('orderIndex', { ascending: true })
        .order('dayNumber', { ascending: true })
        .order('id', { ascending: true });

      if (allowedProgramIds && !programId) {
        query = query.in('programId', allowedProgramIds);
      }
      if (programId) {
        query = query.eq('programId', programId);
      }
      return query;
    };

    let { data, error } = await runWorkoutsQuery(
      lite ? 'id, programId, name, dayName, dayNumber, orderIndex' : '*, exercises(*)'
    );
    if (error && lite && isMissingColumnError(error)) {
      const retry = await runWorkoutsQuery('id, programId, dayName, dayNumber, orderIndex');
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;

    const workouts = (data || []).map((workout: any) => ({
      ...workout,
      name: resolveProgramDayDisplayName(workout) || workout.name || workout.dayName,
      exercises: lite
        ? []
        : (workout.exercises || [])
            .map((ex: any) => enrichExerciseWithTracking(ex))
            .sort((a: any, b: any) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    }));

    return NextResponse.json(workouts, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('Error fetching workouts:', error);
    return NextResponse.json({ error: 'Failed to fetch workouts' }, { status: 500 });
  }
}

// POST: Yeni antreman oluştur veya sil
export async function POST(request: Request) {
  const guard = await requireApiAuth(request, { requireAdmin: true });
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();

    if (body.action === 'delete' && body.id !== undefined) {
      const numericId = parsePositiveInt(body.id);
      if (!numericId) {
        return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
      }
      const data = await deleteWorkoutSafely(numericId);
      return NextResponse.json(
        { success: true, deleted: data?.length || 0 },
        { headers: NO_STORE_HEADERS }
      );
    }

    const parsedProgramId = parsePositiveInt(body.programId);
    const cleanName = typeof body.name === 'string' ? body.name.trim() : '';
    const parsedDayNumber = body.dayNumber ? parsePositiveInt(body.dayNumber) : null;
    const orderIndex = Number.isFinite(Number(body.orderIndex)) ? Number(body.orderIndex) : 0;

    if (!parsedProgramId || !cleanName) {
      return NextResponse.json({ error: 'programId and name are required' }, { status: 400 });
    }

    const { data, error } = await insertProgramDaySafe({
      programId: parsedProgramId,
      dayName: cleanName,
      dayNumber: parsedDayNumber ?? 1,
      orderIndex,
    });

    if (error) throw error;

    return NextResponse.json(
      { ...data, name: data?.name || data?.dayName || cleanName },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('Error in workouts POST:', error);
    return NextResponse.json(
      { error: 'Failed to process workout: ' + (error as Error).message },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

// PUT: Antreman güncelle
export async function PUT(request: Request) {
  const guard = await requireApiAuth(request, { requireAdmin: true });
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const { id, name, dayNumber, orderIndex } = body;

    const numericWorkoutId = parsePositiveInt(id);
    if (!numericWorkoutId) {
      return NextResponse.json({ error: 'Valid id is required' }, { status: 400 });
    }

    const cleanName = name !== undefined ? String(name).trim() : undefined;
    const { data, error } = await updateProgramDaySafe(numericWorkoutId, {
      dayName: cleanName || undefined,
      dayNumber: dayNumber ? parsePositiveInt(dayNumber) : undefined,
      orderIndex: orderIndex !== undefined ? Number(orderIndex) || 0 : undefined,
    });

    if (error) throw error;
    if (!data) {
      return NextResponse.json({ error: 'Workout not found' }, { status: 404 });
    }

    if (cleanName) {
      await propagateRenamedWorkoutToSchedules(numericWorkoutId, cleanName);
    }

    return NextResponse.json({ ...data, name: data?.name || data?.dayName }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('Error updating workout:', error);
    return NextResponse.json({ error: 'Failed to update workout' }, { status: 500 });
  }
}

// DELETE: Antreman sil
export async function DELETE(request: Request) {
  const guard = await requireApiAuth(request, { requireAdmin: true });
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const numericId = parsePositiveInt(searchParams.get('id'));
    if (!numericId) {
      return NextResponse.json({ error: 'Valid id is required' }, { status: 400 });
    }

    const data = await deleteWorkoutSafely(numericId);
    return NextResponse.json(
      { success: true, deleted: data?.length || 0 },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('Error deleting workout:', error);
    return NextResponse.json(
      { error: 'Failed to delete workout: ' + (error as Error).message },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
