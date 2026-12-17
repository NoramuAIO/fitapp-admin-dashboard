import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isValidYmdDate, parsePositiveInt, requireApiAuth } from '@/lib/apiAuth';
import { enrichCompletionWithDuration, isMissingColumnError } from '@/lib/exerciseApiHelpers';
import { fetchProgramDaysByIdsSafe } from '@/lib/scheduleCascade';
import { normalizeUtcTimestamp, getLocalDateString } from '@/lib/fitnessCalculations';
import {
  buildDetailedExportJson,
  filterExportLogs,
  formatDetailedExportCsv,
  formatDetailedExportTxt,
  normalizeExportRecords,
  type EquipmentCategory,
  type ExportFilterOptions,
} from '@/lib/analyticsExport';
import type { ExerciseTrackingType } from '@/lib/exerciseTracking';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

const VALID_EQUIPMENTS = new Set<EquipmentCategory>([
  'machine',
  'dumbbell',
  'barbell',
  'cable',
  'bodyweight',
  'other',
]);

export async function GET(request: Request) {
  const guard = await requireApiAuth(request, { requireAdmin: true });
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const rawUserId = searchParams.get('userId');
    let parsedUserId: number | null = null;
    if (rawUserId && rawUserId !== 'all') {
      parsedUserId = parsePositiveInt(rawUserId);
      if (!parsedUserId) {
        return NextResponse.json(
          { error: 'Geçersiz userId' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    const rawRange = (searchParams.get('range') || 'all').trim();
    const timeRange = (
      ['7d', '1m', '1y', 'all', 'custom'].includes(rawRange) ? rawRange : 'all'
    ) as ExportFilterOptions['timeRange'];

    const startDate = searchParams.get('startDate')?.trim() || null;
    const endDate = searchParams.get('endDate')?.trim() || null;
    if ((startDate && !isValidYmdDate(startDate)) || (endDate && !isValidYmdDate(endDate))) {
      return NextResponse.json(
        { error: 'Tarih formatı YYYY-AA-GG olmalıdır' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawEquipment = (searchParams.get('equipment') || 'all').trim();
    const rawEquipments = searchParams.get('equipments')?.trim() || '';
    const equipments = rawEquipments
      ? (rawEquipments
          .split(',')
          .map((e) => e.trim())
          .filter((e): e is EquipmentCategory =>
            VALID_EQUIPMENTS.has(e as EquipmentCategory)
          ))
      : null;

    const equipment =
      rawEquipment !== 'all' && VALID_EQUIPMENTS.has(rawEquipment as EquipmentCategory)
        ? (rawEquipment as EquipmentCategory)
        : 'all';

    const muscleGroup = searchParams.get('muscleGroup')?.trim() || 'all';
    const trackingType = (searchParams.get('trackingType')?.trim() || 'all') as
      | ExerciseTrackingType
      | 'all';
    const searchQuery = searchParams.get('search')?.trim() || '';
    const rawExercises = searchParams.get('exercises')?.trim() || '';
    const exerciseNames = rawExercises
      ? rawExercises
          .split('||')
          .map((s) => s.trim())
          .filter(Boolean)
      : null;

    const format = (searchParams.get('format') || 'json').toLowerCase();
    const isDownload =
      searchParams.get('download') === '1' || searchParams.get('download') === 'true';

    let query = supabase
      .from('exercise_completions')
      .select(
        'id, userId, exerciseId, sessionId, sets, reps, weight, duration_seconds, notes, completedAt, exercises(id, name, sets, reps, duration, tracking_type, duration_seconds, muscleGroup, dayId, programId), users(id, name), workout_sessions(id, workout_name, workout_id, startTime, duration)'
      )
      .order('completedAt', { ascending: false })
      .limit(10000);

    if (parsedUserId) {
      query = query.eq('userId', parsedUserId);
    }

    let { data, error } = await query;

    if (error && isMissingColumnError(error)) {
      let fallbackQuery = supabase
        .from('exercise_completions')
        .select(
          'id, userId, exerciseId, sessionId, sets, reps, weight, notes, completedAt, exercises(id, name, sets, reps, duration, muscleGroup, dayId, programId), users(id, name), workout_sessions(id, workout_name, workout_id, startTime, duration)'
        )
        .order('completedAt', { ascending: false })
        .limit(10000);
      if (parsedUserId) {
        fallbackQuery = fallbackQuery.eq('userId', parsedUserId);
      }
      const retry = await fallbackQuery;
      data = retry.data as any;
      error = retry.error;
    }

    if (error) {
      throw error;
    }

    const rows = Array.isArray(data) ? data : [];
    const dayIds = Array.from(
      new Set(
        rows
          .map((r: any) => {
            const ex = Array.isArray(r.exercises) ? r.exercises[0] : r.exercises;
            return Number(ex?.dayId);
          })
          .filter((id) => Number.isInteger(id) && id > 0)
      )
    );

    const { data: programDays } = await fetchProgramDaysByIdsSafe(dayIds);
    const programIds = Array.from(
      new Set(
        [
          ...rows.map((r: any) => {
            const ex = Array.isArray(r.exercises) ? r.exercises[0] : r.exercises;
            return Number(ex?.programId);
          }),
          ...(programDays || []).map((d: any) => Number(d?.programId)),
        ].filter((id) => Number.isInteger(id) && id > 0)
      )
    );

    let programs: any[] = [];
    if (programIds.length > 0) {
      const { data: progRows } = await supabase
        .from('programs')
        .select('id, name')
        .in('id', programIds);
      programs = progRows || [];
    }

    const enrichedRows = rows.map((row: any) =>
      enrichCompletionWithDuration({
        ...row,
        completedAt: normalizeUtcTimestamp(row?.completedAt) || row?.completedAt,
      })
    );

    const normalized = normalizeExportRecords(enrichedRows, {
      programDays: programDays || [],
      programs,
    });

    const filters: ExportFilterOptions = {
      userId: parsedUserId ?? 'all',
      equipment,
      equipments: equipments && equipments.length > 0 ? equipments : undefined,
      muscleGroup,
      trackingType,
      exerciseNames,
      searchQuery,
      timeRange,
      startDate,
      endDate,
    };

    const filtered = filterExportLogs(normalized, filters);
    const todaySlug = getLocalDateString(new Date()) || 'export';

    if (format === 'txt') {
      const txtContent = formatDetailedExportTxt(filtered, filters);
      return new NextResponse(txtContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          ...NO_STORE_HEADERS,
          ...(isDownload
            ? {
                'Content-Disposition': `attachment; filename="noramu-kilo-raporu-${todaySlug}.txt"`,
              }
            : {}),
        },
      });
    }

    if (format === 'csv') {
      const csvContent = formatDetailedExportCsv(filtered);
      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          ...NO_STORE_HEADERS,
          ...(isDownload
            ? {
                'Content-Disposition': `attachment; filename="noramu-kilo-raporu-${todaySlug}.csv"`,
              }
            : {}),
        },
      });
    }

    return NextResponse.json(buildDetailedExportJson(filtered, filters), {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        ...(isDownload
          ? {
              'Content-Disposition': `attachment; filename="noramu-kilo-raporu-${todaySlug}.json"`,
            }
          : {}),
      },
    });
  } catch (error) {
    console.error('Error generating analytics export:', error);
    return NextResponse.json(
      { error: 'Detaylı analiz dışa aktarma başarısız oldu' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
