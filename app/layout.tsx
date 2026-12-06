import type { Metadata, Viewport } from 'next'
import { Figtree } from 'next/font/google'
import './globals.css'

// Stand-in face (README open item 1). Self-hosted by next/font at build time.
const figtree = Figtree({ subsets: ['latin'], weight: '300', variable: '--font-figtree', display: 'swap' })

export const metadata: Metadata = {
  title: 'Images',
  robots: { index: false, follow: false },
}

export const viewport: Viewport = { themeColor: '#0A0A0B', colorScheme: 'dark' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" className={figtree.variable}>
      <head>
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,300,0,0&display=block"
        />
      </head>
      <body>{children}</body>
    </html>
  )
}
