import { useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const getSnapshot = () => `${window.location.pathname}${window.location.search}`

window.addEventListener('popstate', emit)

export function useLocation(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function navigate(to: string, options: { replace?: boolean } = {}) {
  if (options.replace) {
    window.history.replaceState(null, '', to)
  } else {
    window.history.pushState(null, '', to)
  }
  emit()
  window.scrollTo({ top: 0 })
}

export function useNavigate() {
  return navigate
}
