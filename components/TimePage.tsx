'use client';

import { useEffect, useState } from 'react';
import { Clock, Dumbbell, Calendar, Search, User, CheckSquare, Activity } from 'lucide-react';
import {
  isRealWorkoutSession,
  isManualTimerSession,
  parseDurationToMinutes,
  extractLocalTimeString,
  getLocalDateString,
} from '@/lib/fitnessCalculations';
import { apiFetch } from '@/lib/clientCache';
import {
  formatIstanbulLocaleDate,
  getStoredSelectedUserId,
  setStoredSelectedUserId,
  subscribeUserSelected,
} from '@/lib/userSelection';

interface WorkoutSession {
  id: number;
  userId: number;
  programId?: number | null;
  startTime: string;
  endTime?: string;
  duration?: string;
  category: string;
  program_name: string;
  user_name?: string;
  completed_exercises: number;
  total_sets?: number;
  total_reps?: number;
  is_manual_timer?: boolean;
}

interface UserModel {
  id: number;
  name: string;
}

export default function TimePage() {
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [users, setUsers] = useState<UserModel[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<number | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'workout' | 'duration'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    fetchUsers();
    const syncSelectedUser = (uid?: number | null) => {
      setSelectedUserId(uid !== undefined ? uid : getStoredSelectedUserId());
    };
    syncSelectedUser();
    return subscribeUserSelected(syncSelectedUser);
  }, []);

  useEffect(() => {
    if (selectedUserId === undefined) return;
    loadSessions();
  }, [selectedUserId]);

  const fetchUsers = async () => {
    try {
      const res = await apiFetch('/api/users?lite=1');
      if (!res.ok) return;
      const data = await res.json();
      setUsers(Array.isArray(data) ? data : []);
    } catch {}
  };

  const loadSessions = async () => {
    try {
      setLoading(true);
      const url = selectedUserId
        ? `/api/workout-sessions?userId=${selectedUserId}&limit=2000`
        : '/api/workout-sessions?limit=2000';
      const response = await apiFetch(url);
      if (!response.ok) {
        setSessions([]);
        return;
      }
      const data = await response.json();
      setSessions(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error loading sessions:', error);
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (dateString: string) => {
    return formatIstanbulLocaleDate(dateString, {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  };

  const getFilteredSessions = () => {
    let filtered = [...sessions];

    if (categoryFilter === 'workout') {
      filtered = filtered.filter(isRealWorkoutSession);
    } else if (categoryFilter === 'duration') {
      filtered = filtered.filter(isManualTimerSession);
    }

    const todayStr = getLocalDateString(new Date());
    const todayNoonMs = new Date(`${todayStr}T12:00:00Z`).getTime();
    if (filter === 'today') {
      filtered = filtered.filter(
        (s) => s.startTime && getLocalDateString(s.startTime) === todayStr
      );
    } else if (filter === 'week' || filter === 'month') {
      const maxDays = filter === 'week' ? 6 : 29;
      filtered = filtered.filter((s) => {
        const ymd = s.startTime ? getLocalDateString(s.startTime) : '';
        if (!ymd) return false;
        const sMs = new Date(`${ymd}T12:00:00Z`).getTime();
        const diffDays = Math.round((todayNoonMs - sMs) / (1000 * 60 * 60 * 24));
        return diffDays >= 0 && diffDays <= maxDays;
      });
    }

    // Text search
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(s => 
        (s.program_name && s.program_name.toLowerCase().includes(term)) ||
        (s.user_name && s.user_name.toLowerCase().includes(term))
      );
    }

    return filtered;
  };

  const filteredSessions = getFilteredSessions();
  const workoutSessions = filteredSessions.filter(isRealWorkoutSession);
  const durationSessions = filteredSessions.filter(isManualTimerSession);

  const workoutDurationMins = workoutSessions.reduce((sum, s) => sum + parseDurationToMinutes(s.duration), 0);
  const gymDurationMins = durationSessions.reduce((sum, s) => sum + parseDurationToMinutes(s.duration), 0);
  const workoutCount = workoutSessions.length;
  const totalExercises = filteredSessions.reduce((sum, s) => sum + (s.completed_exercises || 0), 0);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold text-white mb-2">Zaman Yönetimi ve Geçmiş</h1>
          <p className="text-gray-400">Tamamlanan antrenmanlar ve salonda geçirilen süre takipleri</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-2.5 md:justify-end shrink-0">
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              type="text"
              placeholder="Program veya kullanıcı ara..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-10 bg-[#141414] border border-[#2A2A2A] text-white rounded-xl pl-9 pr-4 text-sm focus:outline-none focus:border-[#6366F1]"
            />
          </div>
          
          <div className="h-10 flex items-center gap-2 bg-[#141414] border border-[#2A2A2A] rounded-xl px-3">
            <User size={15} className="text-[#4ECDC4] shrink-0" />
            <select
              className="bg-transparent text-white text-sm font-medium focus:outline-none cursor-pointer pr-2"
              value={selectedUserId ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                const id = val ? parseInt(val, 10) : null;
                setSelectedUserId(id);
                setStoredSelectedUserId(id);
              }}
            >
              <option value="" className="bg-[#141414]">Tüm Kullanıcılar</option>
              {users.map((u) => (
                <option key={u.id} value={u.id} className="bg-[#141414]">{u.name}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Filter Tabs Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        {/* Category Tabs */}
        <div className="flex gap-2 bg-[#1A1A1A] rounded-2xl p-1.5 border border-[#2A2A2A]">
          {[
            { id: 'all', label: 'Tüm Kayıtlar' },
            { id: 'workout', label: '🏋️ Antrenmanlar' },
            { id: 'duration', label: '⏱️ Salonda Geçen Vakit' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setCategoryFilter(tab.id as any)}
              className={`px-4 py-2 rounded-xl text-xs md:text-sm font-semibold transition-all ${
                categoryFilter === tab.id 
                  ? 'bg-[#6366F1] text-white shadow-md' 
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Time Tabs */}
        <div className="flex gap-2 bg-[#1A1A1A] rounded-2xl p-1.5 border border-[#2A2A2A]">
          {[
            { id: 'all', label: 'Tümü' },
            { id: 'today', label: 'Bugün' },
            { id: 'week', label: 'Son 7 Gün' },
            { id: 'month', label: 'Son 30 Gün' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id as any)}
              className={`px-3 py-1.5 md:px-4 md:py-2 rounded-xl text-xs md:text-sm font-semibold transition-all ${
                filter === tab.id 
                  ? 'bg-[#2A2A2A] text-white border border-white/10' 
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-[#141414] rounded-2xl p-6 border border-[#2A2A2A] flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#6366F1]/10 flex items-center justify-center shrink-0">
            <Dumbbell size={24} className="text-[#6366F1]" />
          </div>
          <div>
            <p className="text-gray-400 text-sm">Toplam Antrenman</p>
            <h3 className="text-2xl font-bold text-white">{workoutCount}</h3>
          </div>
        </div>

        <div className="bg-[#141414] rounded-2xl p-6 border border-[#2A2A2A] flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#5DD97C]/10 flex items-center justify-center shrink-0">
            <Clock size={24} className="text-[#5DD97C]" />
          </div>
          <div>
            <p className="text-gray-400 text-sm">
              {categoryFilter === 'duration' ? 'Salonda Geçen Vakit' : 'Antrenman Süresi'}
            </p>
            <h3 className="text-2xl font-bold text-white">
              {categoryFilter === 'duration'
                ? `${Math.floor(gymDurationMins / 60)}s ${gymDurationMins % 60}dk`
                : `${Math.floor(workoutDurationMins / 60)}s ${workoutDurationMins % 60}dk`}
            </h3>
            {categoryFilter === 'all' && gymDurationMins > 0 && (
              <p className="text-xs text-purple-400 mt-0.5">
                + {Math.floor(gymDurationMins / 60)}s {gymDurationMins % 60}dk salon vakti
              </p>
            )}
          </div>
        </div>

        <div className="bg-[#141414] rounded-2xl p-6 border border-[#2A2A2A] flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#FF6B4A]/10 flex items-center justify-center shrink-0">
            <CheckSquare size={24} className="text-[#FF6B4A]" />
          </div>
          <div>
            <p className="text-gray-400 text-sm">Tamamlanan Hareket</p>
            <h3 className="text-2xl font-bold text-white">{totalExercises}</h3>
          </div>
        </div>
      </div>

      {/* List */}
      <div className="bg-[#141414] rounded-2xl border border-[#2A2A2A] overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-gray-500">Yükleniyor...</div>
        ) : filteredSessions.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center text-center">
            <div className="w-16 h-16 rounded-2xl bg-[#1A1A1A] flex items-center justify-center mb-4">
              <Calendar size={32} className="text-gray-500" />
            </div>
            <p className="text-gray-400">Bu filtrelere uygun oturum kaydı bulunamadı.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#2A2A2A]">
            {filteredSessions.map((session) => {
              const isDurationLog = isManualTimerSession(session);
              const localTime = extractLocalTimeString(session.startTime);

              return (
                <div key={session.id} className="p-5 flex items-center justify-between hover:bg-white/[0.02] transition-colors">
                  <div className="flex items-center gap-4">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center shadow-lg ${
                      isDurationLog 
                        ? 'bg-gradient-to-br from-[#8B5CF6] to-[#EC4899]' 
                        : 'bg-gradient-to-br from-[#6366F1] to-[#8B5CF6]'
                    }`}>
                      {isDurationLog ? <Clock size={20} className="text-white" /> : <Dumbbell size={20} className="text-white" />}
                    </div>
                    <div>
                      <h3 className="text-white font-bold text-lg leading-tight">
                        {isDurationLog ? 'Salonda Geçirilen Vakit' : (session.program_name || 'Antrenman')}
                      </h3>
                      <div className="flex items-center gap-3 mt-1 text-xs text-gray-500 font-medium">
                        {!selectedUserId && (
                          <span className="flex items-center gap-1"><User size={12} /> {session.user_name || 'Kullanıcı'}</span>
                        )}
                        <span className="flex items-center gap-1">
                          <Calendar size={12} /> {formatDate(session.startTime)} · {localTime || 'Gün İçi'}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          isDurationLog 
                            ? 'bg-purple-500/10 text-purple-400 border border-purple-500/20' 
                            : 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20'
                        }`}>
                          {isDurationLog ? 'Süre Takibi' : 'Antrenman'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-6">
                    {session.duration && (
                      <div className="flex flex-col items-end">
                        <span className="text-xs text-gray-500 mb-0.5 flex items-center gap-1"><Clock size={12} /> Süre</span>
                        <span className="text-sm font-bold text-white bg-[#1A1A1A] px-3 py-1 rounded-lg border border-[#2A2A2A]">{session.duration}</span>
                      </div>
                    )}
                    {isDurationLog ? (
                      <div className="flex flex-col items-end">
                        <span className="text-xs text-gray-500 mb-0.5 flex items-center gap-1"><Activity size={12} /> Tür</span>
                        <span className="text-xs font-bold bg-[#8B5CF6]/10 text-[#A78BFA] px-3 py-1.5 rounded-lg border border-[#8B5CF6]/20">
                          Serbest Süre
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-end">
                        <span className="text-xs text-gray-500 mb-0.5 flex items-center gap-1"><CheckSquare size={12} /> Hareket</span>
                        <span className="text-sm font-bold text-white bg-[#5DD97C]/10 text-[#5DD97C] px-3 py-1.5 rounded-lg border border-[#5DD97C]/20">
                          {session.completed_exercises} Hareket
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
