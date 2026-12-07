import { useState } from "react";
import { getFlagImage, getRegionEmoji, getRegionLabel } from "@/lib/region";

export function FlagBadge({
  region,
  className = "h-3.5 w-5",
}: {
  region?: string;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = getFlagImage(region);
  const label = getRegionLabel(region);
  const emoji = getRegionEmoji(region);

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={label}
        title={label}
        onError={() => setImgFailed(true)}
        className={`${className} shrink-0 rounded-[3px] object-cover shadow-xs`}
        loading="lazy"
      />
    );
  }

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center text-[15px] leading-none"
      title={label}
      aria-label={label}
    >
      {emoji}
    </span>
  );
}
