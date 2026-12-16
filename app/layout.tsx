import type { Metadata, Viewport } from 'next'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@xyflow/react/dist/style.css'
import './globals.css'
import './panels.css'

export const viewport: Viewport = { colorScheme: 'dark' }

export const metadata: Metadata = {
  title: 'Scale or Fail · Architecture Lab',
  description: 'Build a system, watch requests flow, and keep your services healthy under load.',
  // The lab already renders dark. Prevent Dark Reader from rewriting SVGs before hydration.
  other: { 'darkreader-lock': 'true' },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>
}
