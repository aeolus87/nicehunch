type BrandProps = { variant?: 'ink' | 'cream' | 'icon'; className?: string; decorative?: boolean }

export function Brand({ variant = 'ink', className, decorative = false }: BrandProps) {
  const icon = variant === 'icon'
  return (
    <img
      src={`${import.meta.env.BASE_URL}brand/nicehunch-${variant}.svg`}
      alt={decorative ? '' : 'NiceHunch'}
      className={className}
      width={icon ? 32 : 144}
      height={icon ? 32 : 29}
    />
  )
}
