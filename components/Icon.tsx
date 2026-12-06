export function Icon({ name, size = 24, color }: { name: string; size?: number; color?: string }) {
  return (
    <span className="ms" aria-hidden="true" style={{ fontSize: size, color }}>
      {name}
    </span>
  )
}
