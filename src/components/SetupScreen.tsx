import { useState } from 'react'
import fullSetupSQL from '../../supabase/full_setup.sql?raw'

const SQL = fullSetupSQL

interface Props {
  onDone: () => void
}

export default function SetupScreen({ onDone }: Props) {
  const [copied, setCopied] = useState(false)

  const copy = () => {
    navigator.clipboard.writeText(SQL)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="size-full bg-bg flex items-center justify-center p-6">
      <div className="w-full max-w-lg">
        <div className="mb-8">
          <span className="text-2xl font-semibold text-fg">SKOOL</span>
          <span className="text-2xl font-semibold text-accent">chat</span>
        </div>

        <h1 className="text-base font-medium text-fg mb-2">One-time database setup</h1>
        <p className="text-sm text-fg-muted mb-5 leading-relaxed">
          Run this SQL in your Supabase project to create the tables SKOOLchat needs. Takes about 10 seconds.
        </p>

        <ol className="space-y-2 mb-5 text-sm text-fg-muted">
          <li><span className="text-fg">1.</span> Go to <strong className="text-fg">supabase.com/dashboard</strong> → your project</li>
          <li><span className="text-fg">2.</span> Click <strong className="text-fg">SQL Editor</strong> in the left sidebar</li>
          <li><span className="text-fg">3.</span> Paste the SQL below and click <strong className="text-fg">Run</strong></li>
          <li><span className="text-fg">4.</span> Come back here and click <strong className="text-fg">Done</strong></li>
        </ol>

        <div className="relative">
          <pre className="bg-surface border border-border rounded text-[11px] text-fg-muted p-4 overflow-auto max-h-52 leading-relaxed font-mono whitespace-pre-wrap">
            {SQL}
          </pre>
          <button
            onClick={copy}
            className="absolute top-2 right-2 bg-surface-2 hover:bg-border border border-border text-xs text-fg px-2.5 py-1 rounded transition-colors"
          >
            {copied ? '✓ Copied' : 'Copy'}
          </button>
        </div>

        <button
          onClick={onDone}
          className="mt-5 w-full bg-accent hover:bg-accent-hover text-fg text-sm font-medium py-2.5 rounded transition-colors"
        >
          I've run the SQL — continue
        </button>
      </div>
    </div>
  )
}
