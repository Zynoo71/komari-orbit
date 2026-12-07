export function OsIcon({ os, className = "size-4" }: { os?: string; className?: string }) {
  const lower = (os || "").toLowerCase();

  if (lower.includes("debian")) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label={os}>
        <title>{os || "Debian"}</title>
        <path
          d="M12.9 3.2c-4.7-.5-8.9 3-9.4 7.7-.5 4.8 2.9 9.1 7.6 9.8 1.4.2 2.9.1 4.1-.3M13.5 6.8c-2.8-.4-5.4 1.6-5.7 4.4-.3 2.8 1.7 5.2 4.4 5.5 2.1.2 4-1.2 4.3-3.2.2-1.6-.9-3-2.5-3.2-1.2-.2-2.3.7-2.4 1.9"
          stroke="#d70a53"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (lower.includes("ubuntu")) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label={os}>
        <title>{os || "Ubuntu"}</title>
        <circle cx="12" cy="12" r="7.5" stroke="#e95420" strokeWidth="1.8" strokeDasharray="9 4.5" />
        <circle cx="12" cy="4.3" r="1.8" fill="#e95420" />
        <circle cx="5.4" cy="15.8" r="1.8" fill="#e95420" />
        <circle cx="18.6" cy="15.8" r="1.8" fill="#e95420" />
      </svg>
    );
  }

  if (lower.includes("arch")) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label={os}>
        <title>{os || "Arch Linux"}</title>
        <path
          d="M12 3.5L4.5 20.5c2.2-1.2 4.4-1.7 6.2-1.5-.4-1.4.1-3.1 1.3-3.1s1.7 1.7 1.3 3.1c1.8-.2 4 .3 6.2 1.5L12 3.5z"
          stroke="#1793d1"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (lower.includes("alpine")) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label={os}>
        <title>{os || "Alpine Linux"}</title>
        <path
          d="M3.5 17.5L9.5 7l4.5 7.5 2.5-3.8L20.5 17.5H3.5z"
          stroke="#0d597f"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (lower.includes("alma") || lower.includes("rocky") || lower.includes("centos") || lower.includes("rhel")) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label={os}>
        <title>{os || "Enterprise Linux"}</title>
        <polygon
          points="12,3.5 19.5,7.8 19.5,16.2 12,20.5 4.5,16.2 4.5,7.8"
          stroke="#10b981"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="12" r="2.2" fill="#10b981" />
      </svg>
    );
  }

  if (lower.includes("windows")) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label={os}>
        <title>{os || "Windows"}</title>
        <rect x="4" y="4" width="7" height="7" rx="1" fill="#38bdf8" />
        <rect x="13" y="4" width="7" height="7" rx="1" fill="#38bdf8" opacity="0.85" />
        <rect x="4" y="13" width="7" height="7" rx="1" fill="#38bdf8" opacity="0.85" />
        <rect x="13" y="13" width="7" height="7" rx="1" fill="#38bdf8" opacity="0.7" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-label={os || "Linux"}>
      <title>{os || "Linux"}</title>
      <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.7" opacity="0.7" />
      <path d="M9 10.5h.01M15 10.5h.01M9.5 15c1.5 1 3.5 1 5 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}
