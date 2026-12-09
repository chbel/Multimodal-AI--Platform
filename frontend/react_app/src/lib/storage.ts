import { useEffect, useState } from 'react'

const PREFIX = 'visionquest:'
// Bump when the shape of saved data changes: data saved by older versions is dropped once instead of crashing views.
const STORAGE_VERSION = '2'

;(function migrate() {
  try {
    if (localStorage.getItem(PREFIX + '__version') !== STORAGE_VERSION) {
      clearAllStored()
      localStorage.setItem(PREFIX + '__version', STORAGE_VERSION)
    }
  } catch {
    /* storage disabled */
  }
})()

/**
 * useState that persists to localStorage (survives reloads and redeploys).
 * `isValid` guards against saved data with an unexpected shape: it is ignored and `initial` is used.
 */
export function useStoredState<T>(key: string, initial: T, isValid?: (value: unknown) => boolean) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(PREFIX + key)
      if (!raw) return initial
      const parsed = JSON.parse(raw) as unknown
      if (parsed === null || parsed === undefined) return initial
      if (isValid && !isValid(parsed)) return initial
      if (Array.isArray(initial) && !Array.isArray(parsed)) return initial
      return parsed as T
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value))
    } catch {
      /* storage full or disabled: keep working in memory */
    }
  }, [key, value])
  return [value, setValue] as const
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export function clearAllStored() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX) && key !== PREFIX + '__version')
      .forEach((key) => localStorage.removeItem(key))
  } catch {
    /* storage disabled: nothing was saved, so there is nothing to clear */
  }
}
