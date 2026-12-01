import { useGT } from "gt-react";

import { StandalonePage, StandalonePageHeader } from "../ui/standalone-page";

export function ConnectCliAuthorizeSurface() {
  const gt = useGT();
  return (
    <StandalonePage>
      <StandalonePageHeader
        context={gt("Browser authorization")}
        title={gt("Cloud CLI authorization is unavailable")}
        description={gt("Cloud relay sign-in is disabled in this local-first build.")}
      />
    </StandalonePage>
  );
}
