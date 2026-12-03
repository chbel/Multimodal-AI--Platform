import { createContext, useContext } from 'react'
import type { HealthResponse, LibraryDoc } from './api'
import type { WorkingImage } from './image'

export interface ModelPrefs {
  text: string // 'auto' or an OpenRouter model id
  vision: string
}

export interface AppContextValue {
  health: HealthResponse | null
  online: boolean
  aiReady: boolean
  image: WorkingImage | null
  setImage: (image: WorkingImage | null) => void
  library: LibraryDoc[]
  addDocs: (docs: Array<{ title: string; text: string }>) => void
  removeDoc: (id: string) => void
  models: ModelPrefs
  setModels: (prefs: ModelPrefs) => void
  notify: (tone: 'error' | 'success', message: string) => void
  goTo: (view: ViewId) => void
}

export type ViewId = 'studio' | 'chat' | 'knowledge' | 'agent' | 'adventure' | 'pipeline' | 'inspector' | 'system'

export const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppContext')
  return value
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))
