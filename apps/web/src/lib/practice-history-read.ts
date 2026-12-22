export type ScopedRead<T> = {
  scope: string
  serial: number
  status: 'loading' | 'ready' | 'error'
  data: T | null
}

export function beginRead<T>(scope: string, serial: number): ScopedRead<T> {
  return { scope, serial, status: 'loading', data: null }
}

export function finishRead<T>(
  current: ScopedRead<T>, scope: string, serial: number, data: T | null
): ScopedRead<T> {
  if (current.scope !== scope || current.serial !== serial) return current
  return { ...current, status: data === null ? 'error' : 'ready', data }
}

/** Never label another account or another requested page's response as current. */
export function visibleRead<T>(current: ScopedRead<T>, scope: string): ScopedRead<T> {
  return current.scope === scope ? current : beginRead<T>(scope, 0)
}
