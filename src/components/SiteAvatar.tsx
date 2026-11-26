import { useState } from 'react';
import { Globe } from 'lucide-react';

interface SiteAvatarProps {
  src?: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isBrand?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<SiteAvatarProps['size']>, string> = {
  sm: 'w-9 h-9 text-sm',
  md: 'w-11 h-11 text-base',
  lg: 'w-16 h-16 text-xl',
  xl: 'w-24 h-24 text-2xl',
};

const PALETTES = [
  'bg-[#2b5278] text-[#8bc9ff]',
  'bg-[#284b63] text-[#7ed6df]',
  'bg-[#3b3355] text-[#c2b5ff]',
  'bg-[#244c41] text-[#76e4c1]',
  'bg-[#4e342e] text-[#ffab91]',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function SiteAvatar({ src, name, size = 'md', isBrand = false }: SiteAvatarProps) {
  const [failed, setFailed] = useState(false);
  const sizeCls = SIZE_CLASSES[size];
  const colorIdx = name.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % PALETTES.length;
  const fallbackCls = isBrand ? 'bg-[#212d3b] text-[#2ea6ff]' : PALETTES[colorIdx];

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeCls} rounded-full object-cover shrink-0 bg-[#1b2633] border border-[#2b3947]`}
      />
    );
  }

  return (
    <div
      className={`${sizeCls} ${fallbackCls} rounded-full shrink-0 flex items-center justify-center font-semibold border border-[#2b3947] select-none`}
      aria-label={name}
    >
      {isBrand ? <Globe className="w-1/2 h-1/2" /> : getInitials(name)}
    </div>
  );
}
