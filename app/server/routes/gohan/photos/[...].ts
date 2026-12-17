import { defineHandler } from "nitro";
import { servePhoto } from "../../../../src/features/gohan/photos.server";

export default defineHandler((event) => servePhoto(event.req));
