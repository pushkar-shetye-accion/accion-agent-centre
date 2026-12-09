export type AccentId = 'accion' | 'signal' | 'iris'
export type Density = 'comfortable' | 'compact'

interface AccentVars {
  '--accent': string
  '--accent-hover': string
  '--accent-glow': string
  '--accent-muted': string
  '--accent-gradient': string
  '--text-accent': string
}

export const ACCENT_OPTIONS: { id: AccentId; label: string; swatch: string }[] = [
  { id: 'accion', label: 'Accion', swatch: '#155eef' },
  { id: 'signal', label: 'Signal', swatch: '#e04f16' },
  { id: 'iris', label: 'Iris', swatch: '#6941c6' },
]

const ACCENTS: Record<AccentId, { light: AccentVars; dark: AccentVars }> = {
  accion: {
    light: {
      '--accent': '#155eef',
      '--accent-hover': '#0f4cd4',
      '--accent-glow': 'rgba(21, 94, 239, 0.18)',
      '--accent-muted': 'rgba(21, 94, 239, 0.10)',
      '--accent-gradient': 'linear-gradient(135deg, #155eef 0%, #0b3fbf 100%)',
      '--text-accent': '#155eef',
    },
    dark: {
      '--accent': '#7eb0ff',
      '--accent-hover': '#a3c6ff',
      '--accent-glow': 'rgba(126, 176, 255, 0.22)',
      '--accent-muted': 'rgba(126, 176, 255, 0.14)',
      '--accent-gradient': 'linear-gradient(135deg, #7eb0ff 0%, #4c82f0 100%)',
      '--text-accent': '#7eb0ff',
    },
  },
  signal: {
    light: {
      '--accent': '#e04f16',
      '--accent-hover': '#c2410c',
      '--accent-glow': 'rgba(224, 79, 22, 0.18)',
      '--accent-muted': 'rgba(224, 79, 22, 0.10)',
      '--accent-gradient': 'linear-gradient(135deg, #e04f16 0%, #9a3412 100%)',
      '--text-accent': '#c2410c',
    },
    dark: {
      '--accent': '#ff8a4c',
      '--accent-hover': '#ffb088',
      '--accent-glow': 'rgba(255, 138, 76, 0.22)',
      '--accent-muted': 'rgba(255, 138, 76, 0.14)',
      '--accent-gradient': 'linear-gradient(135deg, #ff8a4c 0%, #e04f16 100%)',
      '--text-accent': '#ff8a4c',
    },
  },
  iris: {
    light: {
      '--accent': '#6941c6',
      '--accent-hover': '#5925dc',
      '--accent-glow': 'rgba(105, 65, 198, 0.18)',
      '--accent-muted': 'rgba(105, 65, 198, 0.10)',
      '--accent-gradient': 'linear-gradient(135deg, #6941c6 0%, #3e1c96 100%)',
      '--text-accent': '#6941c6',
    },
    dark: {
      '--accent': '#c3b4fd',
      '--accent-hover': '#ddd6fe',
      '--accent-glow': 'rgba(195, 180, 253, 0.22)',
      '--accent-muted': 'rgba(195, 180, 253, 0.14)',
      '--accent-gradient': 'linear-gradient(135deg, #c3b4fd 0%, #8b6cf6 100%)',
      '--text-accent': '#c3b4fd',
    },
  },
}

const STORAGE_KEY = 'accion.appearance'

export function useAppearance() {
  const accent = useState<AccentId>('appearance-accent', () => 'accion')
  const density = useState<Density>('appearance-density', () => 'comfortable')
  const ready = useState('appearance-ready', () => false)
  const colorMode = useColorMode()

  function apply() {
    if (!import.meta.client) return
    const root = document.documentElement
    root.dataset.density = density.value
    root.dataset.accent = accent.value
    const mode = colorMode.value === 'dark' ? 'dark' : 'light'
    const vars = ACCENTS[accent.value][mode]
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value)
    }
  }

  function persist() {
    if (!import.meta.client || !ready.value) return
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      accent: accent.value,
      density: density.value,
    }))
  }

  onMounted(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as { accent?: AccentId; density?: Density }
        if (parsed.accent && parsed.accent in ACCENTS) accent.value = parsed.accent
        if (parsed.density === 'comfortable' || parsed.density === 'compact') density.value = parsed.density
      }
    } catch {
      // Ignore a corrupt preference and keep the defaults.
    }
    ready.value = true
    apply()
  })

  watch([accent, density, () => colorMode.value], () => {
    apply()
    persist()
  })

  return { accent, density, colorMode }
}
