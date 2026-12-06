import { useState } from 'react';
import { Music2 } from 'lucide-react';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function ArtworkImage({
  src,
  alt,
  className = '',
  fallbackLabel,
}: ArtworkImageProps) {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#1C2029] via-[#13161D] to-[#0D0F14] text-zinc-500 border border-white/10 ${className}`}
        aria-label={alt}
      >
        <Music2 className="w-5 h-5 text-zinc-400" />
        {fallbackLabel ? (
          <span className="mt-1 px-2 text-[10px] font-medium text-zinc-400 truncate max-w-full">
            {fallbackLabel}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setHasError(true)}
      className={`object-cover bg-[#13161D] ${className}`}
    />
  );
}
