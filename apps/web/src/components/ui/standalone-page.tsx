import type { ReactNode } from "react";

import { TucanaLogo } from "../TucanaLogo";

export function StandalonePage({ children }: { readonly children: ReactNode }) {
  return (
    // The page owns scrolling because root cannot scroll; safe centering keeps oversized cards top-aligned.
    <div className="flex h-full items-center-safe justify-center overflow-y-auto scrollbar-gutter-both bg-background px-4 py-10 text-foreground sm:px-6">
      <section className="w-full max-w-xl rounded-2xl border border-border bg-card p-6 shadow-lg">
        {children}
      </section>
    </div>
  );
}

export function StandalonePageHeader({
  context,
  title,
  description,
}: {
  readonly context?: ReactNode;
  readonly title: ReactNode;
  readonly description: ReactNode;
}) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
        {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product wordmark */}
        <span className="flex items-center gap-2" role="img" aria-label="Tucana Code">
          <TucanaLogo width={26} height={18} className="h-[18px] w-[26px] shrink-0" />
          <span className="text-base font-semibold tracking-tight text-foreground">
            {/* oxlint-disable-next-line tucana/no-untranslated-copy -- product wordmark */}
            {"Tucana Code"}
          </span>
        </span>
        {context ? <span className="text-sm">{context}</span> : null}
      </div>
      <h1 className="mt-6 text-xl leading-tight font-semibold text-foreground">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
    </>
  );
}
