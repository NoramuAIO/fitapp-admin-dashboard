'use client'

import { useEffect, useState } from 'react';
import { deduplicateCompletions } from '@/lib/fitnessCalculations';

interface User {
  id: number;
  name: string;
  email: string;
}

interface Stats {
  date: string;
  steps: number;
  calories: number;
  distance: number;
}

interface UserDashboardProps {
  userId: number;
  onChangeUser: () => void;
}

export default function UserDashboard({ userId, onChangeUser }: UserDashboardProps) {
  const [user, setUser] = useState<User | null>(null);
  const [stats, setStats] = useState<Stats[]>([]);
  const [workoutStats, setWorkoutStats] = useState({
    totalSets: 0,
    totalExercises: 0,
    totalPrograms: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchUserData();
  }, [userId]);

  const fetchUserData = async () => {
    try {
      // Fetch user info
      const usersResponse = await fetch('/api/users');
      const users = await usersResponse.json();
      const currentUser = users.find((u: User) => u.id === userId);
      setUser(currentUser);

      // Fetch workout sessions and actual exercise completions in parallel
      const [sessionsResponse, completionsResponse, programsResponse] = await Promise.all([
        fetch(`/api/workout-sessions?userId=${userId}&limit=all`),
        fetch(`/api/exercise-completions?userId=${userId}&limit=all`),
        fetch('/api/programs'),
      ]);
      const sessions = sessionsResponse.ok ? await sessionsResponse.json() : [];
      const rawCompletions = completionsResponse.ok ? await completionsResponse.json() : [];
      const programs = programsResponse.ok ? await programsResponse.json() : [];

      // Calculate workout stats only from actual workouts
      const sessionList = Array.isArray(sessions) ? sessions : [];
      const workoutSessions = sessionList.filter((s: any) => !s.is_manual_timer && s.programId != null);
      const dedupedCompletions = deduplicateCompletions(Array.isArray(rawCompletions) ? rawCompletions : []);
      const setsBySessionId = new Map<number, number>();
      const exercisesBySessionId = new Map<number, number>();
      for (const comp of dedupedCompletions) {
        const sid = Number(comp?.sessionId ?? comp?.session_id ?? 0);
        if (sid > 0) {
          setsBySessionId.set(sid, (setsBySessionId.get(sid) || 0) + Math.max(0, Number(comp?.sets) || 0));
          exercisesBySessionId.set(sid, (exercisesBySessionId.get(sid) || 0) + 1);
        }
      }

      const totalExercises =
        workoutSessions.length > 0
          ? workoutSessions.reduce((sum: number, s: any) => {
              const sid = Number(s?.id || 0);
              return sum + (Number(s?.completed_exercises) || exercisesBySessionId.get(sid) || 0);
            }, 0)
          : dedupedCompletions.length;

      let totalSets = 0;
      for (const session of workoutSessions) {
        const sid = Number(session?.id || 0);
        const completionSets = setsBySessionId.get(sid);
        if (session.total_sets && Number(session.total_sets) > 0) {
          totalSets += Number(session.total_sets);
        } else if (completionSets !== undefined && completionSets > 0) {
          totalSets += completionSets;
        } else {
          totalSets += Number(session.completed_exercises) || 0;
        }
      }
      
      setWorkoutStats({
        totalSets: Math.round(totalSets),
        totalExercises,
        totalPrograms: Array.isArray(programs) ? programs.length : 0,
      });
    } catch (error) {
      console.error('Error fetching user data:', error);
    } finally {
      setLoading(false);
    }
  };

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  const getAvatarColor = (id: number) => {
    const colors = [
      'from-purple-500 to-indigo-600',
      'from-green-500 to-emerald-600',
      'from-orange-500 to-red-600',
      'from-blue-500 to-cyan-600',
      'from-pink-500 to-rose-600',
      'from-yellow-500 to-orange-600',
    ];
    return colors[id % colors.length];
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-400">Yükleniyor...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-400">Kullanıcı bulunamadı</div>
      </div>
    );
  }

  const totalSteps = stats.reduce((sum, s) => sum + (s.steps || 0), 0);
  const totalCalories = stats.reduce((sum, s) => sum + (s.calories || 0), 0);
  const totalDistance = stats.reduce((sum, s) => sum + (s.distance || 0), 0);

  return (
    <div className="p-8">
      {/* User Header */}
      <div className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <div className={`w-20 h-20 rounded-2xl bg-gradient-to-br ${getAvatarColor(user.id)} flex items-center justify-center text-white text-2xl font-bold shadow-xl`}>
            {getInitials(user.name)}
          </div>
          <div>
            <h1 className="text-3xl font-bold text-white mb-1">{user.name}</h1>
            <p className="text-gray-400">{user.email}</p>
          </div>
        </div>
        <button
          onClick={onChangeUser}
          className="px-6 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl transition-colors border border-white/10"
        >
          Kullanıcı Değiştir
        </button>
      </div>

      {/* Stats Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-gradient-to-br from-purple-500/20 to-indigo-600/20 rounded-2xl p-6 border border-purple-500/30">
          <div className="text-gray-300 mb-2">Toplam Set</div>
          <div className="text-4xl font-bold text-white">{workoutStats.totalSets.toLocaleString()}</div>
        </div>

        <div className="bg-gradient-to-br from-green-500/20 to-emerald-600/20 rounded-2xl p-6 border border-green-500/30">
          <div className="text-gray-300 mb-2">Toplam Hareket</div>
          <div className="text-4xl font-bold text-white">{workoutStats.totalExercises.toLocaleString()}</div>
        </div>

        <div className="bg-gradient-to-br from-orange-500/20 to-red-600/20 rounded-2xl p-6 border border-orange-500/30">
          <div className="text-gray-300 mb-2">Toplam Program</div>
          <div className="text-4xl font-bold text-white">{workoutStats.totalPrograms}</div>
        </div>
      </div>
    </div>
  );
}
