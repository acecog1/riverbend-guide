// BG3-A10: browser-side evidence explorer that answers only from a frozen snapshot.
// The snapshot is produced in Node by build_guide_ui_bundle.mjs from the real, signed
// review-only explorer (same pinned CivicOS cards and preserved engine oracle). In the
// page nothing is fetched or computed beyond the snapshot; unknown requests fail closed.
const keyOf = resources => [...resources].sort().join("+");

export function createStaticExplorer(bundle) {
  if (!bundle || bundle.schema !== "acecog/bg3/guide-ui-bundle/v1" || typeof bundle.resolutions !== "object") throw Error("guide snapshot missing or wrong version");
  const table = new Map(Object.entries(bundle.resolutions));
  return Object.freeze({
    catalog: () => structuredClone(bundle.catalog || []),
    async resolve(plan) {
      const resources = Array.isArray(plan?.resources) ? plan.resources : [];
      const hit = table.get(keyOf(resources));
      return hit ? structuredClone(hit) : {status: "unavailable", reason: "not in this snapshot", modelDispatch: "DENIED"};
    },
  });
}
export {keyOf};
