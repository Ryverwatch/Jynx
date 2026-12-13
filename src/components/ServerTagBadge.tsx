export default function ServerTagBadge({ tag, color, title }: { tag?: string; color?: string; title?: string }) {
  if (!tag) return null
  return (
    <span
      className="inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold leading-none text-fg"
      style={{
        borderColor: color || 'var(--color-border)',
        backgroundColor: `color-mix(in srgb, ${color || 'var(--color-accent)'} 18%, transparent)`,
      }}
      title={title}
    >
      {tag}
    </span>
  )
}
