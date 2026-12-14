export function uploadsEnabled() {
  return (process.env.PACENOTES_UPLOADS_ENABLED || "true") === "true";
}
