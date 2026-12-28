import ContentAnalytics from "../modules/social/ContentAnalytics";
import type { Scope } from "../types";

export default function Dashboard({
  scope,
  setScope,
}: {
  scope: Scope;
  setScope: (s: Scope) => void;
}) {
  return <ContentAnalytics scope={scope} setScope={setScope} />;
}
