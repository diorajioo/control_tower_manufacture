import { useQuery } from '@tanstack/react-query'

export type AppUser = { email: string; name: string }

async function fetchMe(): Promise<AppUser> {
  const res = await fetch('/api/me')
  if (!res.ok) throw new Error('unauthenticated')
  return res.json()
}

export function useUser() {
  const { data: user, status, error } = useQuery<AppUser>({
    queryKey: ['me'],
    queryFn: fetchMe,
    retry: false,
    staleTime: 5 * 60 * 1000,
  })

  if (status === 'error' && (error as Error)?.message === 'unauthenticated') {
    // Platform SSO will redirect — navigate to backend auth
    window.location.href = '/api/auth/login'
  }

  return { user: user ?? null, status }
}

export function signOut() {
  window.location.href = '/api/auth/logout'
}
