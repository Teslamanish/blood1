export const DEV_API_REVISION = "lifeline-backend-v1";

export function classifyExistingApi(health) {
  if (!health || health.service !== "LifeLine API") return "other";
  if (health.apiRevision !== DEV_API_REVISION) return "outdated";
  return "compatible";
}
