import { useGT } from "gt-react";
import type { ReactNode } from "react";

export function DraftHeroProjectHeading({
  children,
  projectName,
}: {
  children: ReactNode;
  projectName: string;
}) {
  const gt = useGT();
  void projectName;

  return (
    <div
      data-slot="tucana-session-briefing-heading"
      className="flex w-full flex-col items-center justify-center text-center"
    >
      <h1 className="flex max-w-full flex-wrap items-baseline justify-center gap-x-2 gap-y-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
        <span className="font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {gt("New Session")}
        </span>
        <span aria-hidden="true" className="text-muted-foreground/60">
          ·
        </span>
        <span className="min-w-0 max-w-full">{children}</span>
      </h1>
    </div>
  );
}
