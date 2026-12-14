import { definePlugin } from "nitro";
import { refreshTripImages } from "../../src/features/trip/preview-cache.server";

export default definePlugin((nitro) => {
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (pending) return;
    pending = refreshTripImages()
      .catch(() => console.error("Trip image refresh failed"))
      .finally(() => {
        pending = undefined;
      });
  }, 60_000).unref();
  nitro.hooks.hook("close", async () => {
    clearInterval(timer);
    await pending;
  });
});
