import { useGT } from "gt-react";

import { StandalonePage, StandalonePageHeader } from "../ui/standalone-page";

export function ApproveAgentSurface() {
  const gt = useGT();
  return (
    <StandalonePage>
      <StandalonePageHeader
        context={gt("Agent sign-in")}
        title={gt("Cloud approval is unavailable")}
        description={gt("Cloud relay approval is disabled in this local-first build.")}
      />
    </StandalonePage>
  );
}
