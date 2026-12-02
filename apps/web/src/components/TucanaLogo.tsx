import type { SVGProps } from "react";

/**
 * Tucana Constellation mark (Alpha, Beta, Gamma, Delta, Epsilon, Zeta Tucanae polygon).
 */
export function TucanaLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 120 80"
      width={36}
      height={24}
      fill="none"
      // oxlint-disable-next-line tucana/no-untranslated-copy -- product mark label
      aria-label="Tucana Constellation"
      {...props}
    >
      <polyline
        points="16,44 62,14 98,35 84,65"
        stroke="var(--accent-constellation)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.85"
      />
      <polyline
        points="16,44 26,60 40,62 62,14"
        stroke="var(--accent-constellation)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.85"
      />
      {[
        { cx: 16, cy: 44, r: 2.8, isAlpha: false },
        { cx: 26, cy: 60, r: 2.4, isAlpha: false },
        { cx: 40, cy: 62, r: 2.8, isAlpha: false },
        { cx: 62, cy: 14, r: 3.4, isAlpha: false },
        { cx: 98, cy: 35, r: 4.2, isAlpha: true },
        { cx: 84, cy: 65, r: 2.8, isAlpha: false },
      ].map((star) => (
        <circle
          key={`${star.cx}-${star.cy}`}
          cx={star.cx}
          cy={star.cy}
          r={star.r}
          fill={star.isAlpha ? "var(--accent-star)" : "var(--accent-constellation)"}
          stroke={star.isAlpha ? "var(--accent-constellation)" : "var(--bg-surface)"}
          strokeWidth={star.isAlpha ? 1.1 : 0.75}
        />
      ))}
    </svg>
  );
}
