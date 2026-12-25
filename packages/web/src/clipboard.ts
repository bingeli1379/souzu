// A command or a fix copied for the person to paste, with a toast that says so.
export function useCopy(): (text: string) => Promise<void> {
  const toast = useToast()
  return async (text) => {
    await navigator.clipboard.writeText(text)
    toast.add({ title: 'Copied', color: 'success' })
  }
}
