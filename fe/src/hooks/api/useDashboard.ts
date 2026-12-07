import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'

export interface DashboardFilters {
  plant?: string
  startDate?: string
  endDate?: string
  period?: string
}

function params(f: DashboardFilters) {
  const p = new URLSearchParams()
  if (f.plant)     p.set('plant', f.plant)
  if (f.startDate) p.set('startDate', f.startDate)
  if (f.endDate)   p.set('endDate', f.endDate)
  if (f.period)    p.set('period', f.period)
  return p.toString() ? `?${p}` : ''
}

export function useKpi(f: DashboardFilters) {
  return useQuery({
    queryKey: ['kpi', f],
    queryFn: () => apiFetch(`/api/dashboard/kpi${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function usePlants() {
  return useQuery({
    queryKey: ['plants'],
    queryFn: () => apiFetch<string[]>('/api/dashboard/plants'),
    staleTime: 24 * 60 * 60 * 1000,
  })
}

export function useEtl() {
  return useQuery({
    queryKey: ['etl'],
    queryFn: () => apiFetch<{ timestamp: string | null }>('/api/dashboard/etl'),
    staleTime: 15 * 60 * 1000,
  })
}

export function useSummary(f: DashboardFilters) {
  return useQuery({
    queryKey: ['summary', f],
    queryFn: () => apiFetch(`/api/dashboard/summary${params(f)}`),
    staleTime: 5 * 60 * 60 * 1000,
  })
}

export function useTrends(f: DashboardFilters & { kpiType?: string; grain?: string; outputMode?: string }) {
  const p = new URLSearchParams()
  if (f.plant)      p.set('plant', f.plant)
  if (f.startDate)  p.set('startDate', f.startDate)
  if (f.endDate)    p.set('endDate', f.endDate)
  if (f.period)     p.set('period', f.period)
  if (f.kpiType)    p.set('kpiType', f.kpiType)
  if (f.grain)      p.set('grain', f.grain)
  if (f.outputMode) p.set('outputMode', f.outputMode)
  return useQuery({
    queryKey: ['trends', f],
    queryFn: () => apiFetch(`/api/dashboard/trends?${p}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useOutputStats(f: DashboardFilters) {
  return useQuery({
    queryKey: ['output-stats', f],
    queryFn: () => apiFetch(`/api/dashboard/output-stats${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useOutputBulkTrend(f: DashboardFilters & { grain?: string }) {
  const p = new URLSearchParams()
  if (f.plant)     p.set('plant', f.plant)
  if (f.startDate) p.set('startDate', f.startDate)
  if (f.endDate)   p.set('endDate', f.endDate)
  if (f.period)    p.set('period', f.period)
  if (f.grain)     p.set('grain', f.grain)
  return useQuery({
    queryKey: ['output-bulk-trend', f],
    queryFn: () => apiFetch(`/api/dashboard/output-bulk-trend?${p}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useOutputLine(f: DashboardFilters & { mode?: string }) {
  const p = new URLSearchParams()
  if (f.plant)     p.set('plant', f.plant)
  if (f.startDate) p.set('startDate', f.startDate)
  if (f.endDate)   p.set('endDate', f.endDate)
  if (f.period)    p.set('period', f.period)
  if (f.mode)      p.set('mode', f.mode)
  return useQuery({
    queryKey: ['output-line', f],
    queryFn: () => apiFetch(`/api/dashboard/output-line?${p}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useOutputMix(f: DashboardFilters & { mode?: string }) {
  const p = new URLSearchParams()
  if (f.plant)     p.set('plant', f.plant)
  if (f.startDate) p.set('startDate', f.startDate)
  if (f.endDate)   p.set('endDate', f.endDate)
  if (f.period)    p.set('period', f.period)
  if (f.mode)      p.set('mode', f.mode)
  return useQuery({
    queryKey: ['output-mix', f],
    queryFn: () => apiFetch(`/api/dashboard/output-mix?${p}`),
    staleTime: 60 * 60 * 1000,
  })
}
