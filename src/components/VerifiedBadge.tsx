export default function VerifiedBadge({ verified, className = 'size-4' }: { verified?: boolean; className?: string }) {
  if (!verified) return null

  return (
    <span title="Verified account" aria-label="Verified account" className="inline-flex shrink-0 text-blue-400">
      <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M10.3 2.6a2.2 2.2 0 0 1 3.4 0l1 1.2 1.6-.1a2.2 2.2 0 0 1 2.4 2.4l-.1 1.6 1.2 1a2.2 2.2 0 0 1 0 3.4l-1.2 1 .1 1.6a2.2 2.2 0 0 1-2.4 2.4l-1.6-.1-1 1.2a2.2 2.2 0 0 1-3.4 0l-1-1.2-1.6.1a2.2 2.2 0 0 1-2.4-2.4l.1-1.6-1.2-1a2.2 2.2 0 0 1 0-3.4l1.2-1-.1-1.6a2.2 2.2 0 0 1 2.4-2.4l1.6.1 1-1.2Z" />
        <path d="m8.4 12 2.2 2.2 5-5" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}
