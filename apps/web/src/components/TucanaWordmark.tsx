import type { SVGProps } from "react";

export function TucanaWordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="2" y="2" width="28" height="28" rx="7" fill="currentColor" fillOpacity="0.12" />
      <path
        d="M8 22C8 15.3726 12.4772 10 18 10H24.5C24.5 14.4183 21.366 18 17.5 18H14.5C13.1193 18 12 19.1193 12 20.5V22H8Z"
        fill="currentColor"
      />
      <circle cx="15.5" cy="13.5" r="1.25" fill="var(--background, #111111)" />
    </svg>
  );
}
