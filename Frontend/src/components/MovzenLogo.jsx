import { useId } from "react";
import { Link } from "react-router";

const TICKET_OUTER_PATH =
  "M15.75 0.75H48.25A15 15 0 0 1 63.25 15.75V25.24A6.8 6.8 0 0 0 63.25 38.76V48.25A15 15 0 0 1 48.25 63.25H15.75A15 15 0 0 1 0.75 48.25V38.76A6.8 6.8 0 0 0 0.75 25.24V15.75A15 15 0 0 1 15.75 0.75Z";
const TICKET_INNER_PATH =
  "M16.92 4.65H47.08A12.27 12.27 0 0 1 59.35 16.92V22.36A10.7 10.7 0 0 0 59.35 41.64V47.08A12.27 12.27 0 0 1 47.08 59.35H16.92A12.27 12.27 0 0 1 4.65 47.08V41.64A10.7 10.7 0 0 0 4.65 22.36V16.92A12.27 12.27 0 0 1 16.92 4.65Z";

function LogoInitial({ stroke }) {
  return (
    <g stroke={stroke} strokeLinecap="round" strokeLinejoin="round">
      <path d="M16.4 41.2L17.8 22.8" strokeWidth="7.3" />
      <path d="M47.6 41.2L46.2 22.8" strokeWidth="7.3" />
      <path d="M18.0 22.8L32.0 36.2L46.0 22.8" strokeWidth="6.4" />
    </g>
  );
}

export function MovzenWordmark({ className = "", onClick }) {
  return (
    <Link className={`brand ${className}`.trim()} to="/" onClick={onClick} aria-label="Movzen home">
      <svg className="brand-initial" viewBox="12 18 40 28" fill="none" aria-hidden="true">
        <LogoInitial stroke="currentColor" />
      </svg>
      <span>ovzen</span>
    </Link>
  );
}

export default function MovzenLogo({ compact = false }) {
  const uid = useId().replace(/:/g, "");
  const bgId = `mz-bg-${uid}`;
  const spotId = `mz-spot-${uid}`;
  const rimId = `mz-rim-${uid}`;
  const inkId = `mz-ink-${uid}`;

  return (
    <span className={compact ? "brand-symbol brand-symbol-compact brand-symbol-mark" : "brand-symbol brand-symbol-mark"} aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none" role="presentation">
        <defs>
          <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#1a1d24" style={{ stopColor: "var(--logo-bg-0, #1a1d24)" }} />
            <stop offset="1" stopColor="#0b0c10" style={{ stopColor: "var(--logo-bg-1, #0b0c10)" }} />
          </linearGradient>
          <radialGradient id={spotId} cx="32" cy="20" r="29" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#8fb4ff" style={{ stopColor: "var(--logo-accent, #8fb4ff)", stopOpacity: "var(--logo-spot-op, 0.14)" }} />
            <stop offset="1" stopColor="#8fb4ff" style={{ stopColor: "var(--logo-accent, #8fb4ff)", stopOpacity: "0" }} />
          </radialGradient>
          <linearGradient id={rimId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#9fc0ff" style={{ stopColor: "var(--logo-rim-0, #9fc0ff)", stopOpacity: "var(--logo-rim-0-op, 0.5)" }} />
            <stop offset="0.5" stopColor="#f4f4f6" style={{ stopColor: "var(--logo-rim-mid, #f4f4f6)", stopOpacity: "var(--logo-rim-mid-op, 0.18)" }} />
            <stop offset="1" stopColor="#f4f4f6" style={{ stopColor: "var(--logo-rim-1, #f4f4f6)", stopOpacity: "var(--logo-rim-1-op, 0.08)" }} />
          </linearGradient>
          <linearGradient id={inkId} x1="12" y1="18" x2="52" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#c2d7ff" style={{ stopColor: "var(--logo-ink-0, #c2d7ff)" }} />
            <stop offset="1" stopColor="#73a0f7" style={{ stopColor: "var(--logo-ink-1, #73a0f7)" }} />
          </linearGradient>
        </defs>
        <path d={TICKET_OUTER_PATH} fill={`url(#${bgId})`} />
        <path d={TICKET_OUTER_PATH} fill={`url(#${spotId})`} />
        <path
          d={TICKET_INNER_PATH}
          stroke="#8fb4ff"
          style={{ stroke: "var(--logo-accent, #8fb4ff)", strokeOpacity: "var(--logo-frame-op, 0.24)" }}
          strokeWidth="0.96"
        />
        <LogoInitial stroke={`url(#${inkId})`} />
        <path d={TICKET_OUTER_PATH} stroke={`url(#${rimId})`} strokeWidth="1.44" />
      </svg>
    </span>
  );
}
