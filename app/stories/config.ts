export function readPublicConfig() {
  return { googleMapsApiKey: "", googleMapId: "offline" };
}

export function getPublicConfig() {
  return {
    ...readPublicConfig(),
    language: "en",
    authEnabled: false,
    gohanEnabled: false,
    gohanConnectable: false,
    googlePlanner: false,
    uploadsEnabled: true,
    description: "Plan a trip together",
    logoAlt: "PaceNotes",
  } as const;
}
