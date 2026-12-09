export function useOpenCreate(open: () => void) {
  const route = useRoute()
  const router = useRouter()

  watch(
    () => route.query.create,
    (value) => {
      if (value !== '1') return
      open()
      const query = { ...route.query }
      delete query.create
      router.replace({ query })
    },
    { immediate: true },
  )
}
