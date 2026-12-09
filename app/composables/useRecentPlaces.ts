import { NAV_ITEMS } from '~/utils/brand'

export interface RecentPlace {
  path: string
  label: string
  icon: string
}

const STORAGE_KEY = 'accion.recent'
const MAX_RECENT = 5

export function useRecentPlaces() {
  const recent = useState<RecentPlace[]>('recent-places', () => [])
  const route = useRoute()

  function labelFor(path: string) {
    const match = NAV_ITEMS
      .filter(item => item.to !== '/' && (path === item.to || path.startsWith(item.to + '/')))
      .sort((a, b) => b.to.length - a.to.length)[0]
    if (!match || path === match.to) return null
    const slug = path.slice(match.to.length + 1).split('/')[0]
    return { label: slug || match.label, icon: match.icon }
  }

  function remember(path: string) {
    const place = labelFor(path)
    if (!place) return
    const next = [
      { path, ...place },
      ...recent.value.filter(item => item.path !== path),
    ].slice(0, MAX_RECENT)
    recent.value = next
    if (import.meta.client) localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  onMounted(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
      const stored = JSON.parse(raw) as RecentPlace[]
      recent.value = stored.filter(item => labelFor(item.path))
    }
    } catch {
      recent.value = []
    }
    remember(route.path)
  })

  watch(() => route.path, remember)

  return { recent }
}
