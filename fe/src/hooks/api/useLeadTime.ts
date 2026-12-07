import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'

export interface LeadTimeFilters {
  plant?: string
  startDate?: string
  endDate?: string
  period?: string
  scope?: 'created' | 'released'
  metric?: 'gross' | 'nett'
  grain?: 'week' | 'month'
  // dimension filters
  line?: string
  skuGroup?: string
  sku?: string
  variant?: string
  activity?: string
  lineCategory?: string
  noPo?: string
  bin?: number
}

function params(f: LeadTimeFilters) {
  const p = new URLSearchParams()
  Object.entries(f).forEach(([k, v]) => {
    if (v != null && v !== '') p.set(k, String(v))
  })
  return p.toString() ? `?${p}` : ''
}

export function useLeadTimeAnalysis(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-analysis', f],
    queryFn: () => apiFetch(`/api/lead-time/analysis${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimeDistribution(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-distribution', f],
    queryFn: () => apiFetch(`/api/lead-time/distribution${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimePoList(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-po-list', f],
    queryFn: () => apiFetch(`/api/lead-time/po-list${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimeLines(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-lines', f],
    queryFn: () => apiFetch(`/api/lead-time/lines${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimeStages(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-stages', f],
    queryFn: () => apiFetch(`/api/lead-time/stages${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimeTrend(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-trend', f],
    queryFn: () => apiFetch(`/api/lead-time/trend${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimeCharts(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-charts', f],
    queryFn: () => apiFetch(`/api/lead-time/charts${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimeScatter(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-scatter', f],
    queryFn: () => apiFetch(`/api/lead-time/scatter${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimeOptions(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-options', f],
    queryFn: () => apiFetch(`/api/lead-time/options${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}

export function useLeadTimeNote(f: LeadTimeFilters) {
  return useQuery({
    queryKey: ['lt-note', f],
    queryFn: () => apiFetch(`/api/lead-time/note${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}
