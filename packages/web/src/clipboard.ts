import { messageOf } from './api'

// Browsers leave the clipboard out of a page on plain http, such as a board opened over the wifi
// (souzu start --host).
export async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard === undefined)
    throw new Error('This browser only copies over https or on localhost: select it and copy')
  await navigator.clipboard.writeText(text)
}

// A command or a fix copied for the person to paste, with a toast that says so.
export function useCopy(): (text: string) => Promise<void> {
  const toast = useToast()
  return async (text) => {
    try {
      await writeClipboard(text)
      toast.add({ title: 'Copied', color: 'success' })
    } catch (e) {
      toast.add({ title: messageOf(e), color: 'warning' })
    }
  }
}
