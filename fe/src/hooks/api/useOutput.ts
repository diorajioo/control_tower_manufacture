import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'

export interface OutputFilters {
  plant?: string
  startDate?: string
  endDate?: string
  period?: string
  mode?: 'fg' | 'bulk'
}

function params(f: OutputFilters) {
  const p = new URLSearchParams()
  Object.entries(f).forEach(([k, v]) => { if (v) p.set(k, v) })
  return p.toString() ? `?${p}` : ''
}

export function useOutputPoList(f: OutputFilters) {
  return useQuery({
    queryKey: ['output-po-list', f],
    queryFn: () => apiFetch(`/api/output/po-list${params(f)}`),
    staleTime: 60 * 60 * 1000,
  })
}
