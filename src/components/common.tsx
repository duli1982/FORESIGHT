import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Severity } from '../types';

/** Tracks an element's width so SVG charts render crisp at any size. */
export function useWidth<T extends HTMLElement>(fallback = 600): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export const SEVERITY_COLOR: Record<Severity, string> = {
  critical: 'var(--critical)',
  serious: 'var(--serious)',
  warning: 'var(--warning)',
  good: 'var(--good)',
};
export const SEVERITY_LABEL: Record<Severity, string> = { critical: 'Critical', serious: 'Serious', warning: 'Watch', good: 'Stable' };

/** Status is never colour alone: every severity has its own icon shape and a text label. */
export function SeverityIcon({ severity }: { severity: Severity }) {
  const c = SEVERITY_COLOR[severity];
  return (
    <svg className="sev-icon" viewBox="0 0 16 16" aria-hidden>
      {severity === 'critical' && (
        <>
          <polygon points="5,1 11,1 15,5 15,11 11,15 5,15 1,11 1,5" fill={c} />
          <rect x="7.1" y="4" width="1.8" height="5.5" rx="0.9" fill="#fff" />
          <circle cx="8" cy="11.6" r="1.1" fill="#fff" />
        </>
      )}
      {severity === 'serious' && (
        <>
          <path d="M8 1.2 15 14H1z" fill={c} />
          <rect x="7.1" y="5.5" width="1.8" height="4.6" rx="0.9" fill="#0b0b0b" />
          <circle cx="8" cy="12" r="1" fill="#0b0b0b" />
        </>
      )}
      {severity === 'warning' && (
        <>
          <circle cx="8" cy="8" r="7" fill={c} />
          <rect x="7.1" y="3.6" width="1.8" height="5.4" rx="0.9" fill="#0b0b0b" />
          <circle cx="8" cy="11.4" r="1" fill="#0b0b0b" />
        </>
      )}
      {severity === 'good' && (
        <>
          <circle cx="8" cy="8" r="7" fill={c} />
          <path d="M4.6 8.2 7 10.5l4.4-4.8" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

export function SeverityPill({ severity }: { severity: Severity }) {
  return (
    <span className="pill">
      <SeverityIcon severity={severity} />
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

export function Card({ title, sub, children, className = '', right }: { title?: ReactNode; sub?: ReactNode; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <div className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHead({ title, intro, right }: { title: string; intro: ReactNode; right?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        <p>{intro}</p>
      </div>
      {right}
    </div>
  );
}

export function Stat({ label, value, range, delta }: { label: string; value: string; range?: string; delta?: ReactNode }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value num">{value}</div>
      {range && <div className="range num">{range}</div>}
      {delta && <div className="delta">{delta}</div>}
    </div>
  );
}

export function utilSeverity(u: number): Severity {
  return u > 1 ? 'critical' : u > 0.92 ? 'serious' : u > 0.85 ? 'warning' : 'good';
}
