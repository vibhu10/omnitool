import { useId } from 'react'

export function BrandLogo({ size = 40 }: { size?: number }) {
  const gradient = useId().replace(/:/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs><linearGradient id={gradient} x1="13" y1="11" x2="53" y2="54" gradientUnits="userSpaceOnUse"><stop stopColor="#8B8CFF" /><stop offset=".55" stopColor="#5D6BEE" /><stop offset="1" stopColor="#5EDBC5" /></linearGradient></defs>
      <rect x="1" y="1" width="62" height="62" rx="18" fill="#171D38" />
      <path d="M32 12C20.95 12 12 20.95 12 32C12 43.05 20.95 52 32 52C43.05 52 52 43.05 52 32H41C41 36.97 36.97 41 32 41C27.03 41 23 36.97 23 32C23 27.03 27.03 23 32 23V12Z" fill={`url(#${gradient})`} />
      <rect x="38" y="12" width="14" height="14" rx="5" fill="#F0F3FF" />
      <path d="M40 24L29 35" stroke="#F0F3FF" strokeWidth="7" strokeLinecap="round" />
    </svg>
  )
}
