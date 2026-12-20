import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { gohanConnectable, gohanOrigin } from "../gohan/config.server";
import {
  cancelGohan,
  confirmGohan,
  disconnectGohan,
  gohanAccountStatus,
  previewGohan,
} from "../gohan/connection.server";
import { failureText } from "../gohan/messages";
import { GohanError } from "../gohan/service.server";
import { requestLanguage } from "../trip/browser-language";
import { createTripText } from "../trip/language";
import { authConfig } from "./config.server";
import { GohanPage, GohanSettings, type GohanState, gohanFailure, gohanPath } from "./GohanPage";
import { page, rejectionPage } from "./grant-pages.server";
import { form, login, responseHeaders, unavailable, webGuard } from "./oauth.server";
import { getSession } from "./session.server";

const action = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("verify"),
    gohanOrigin: z.string(),
    token: z.string().max(128),
  }),
  z.strictObject({
    action: z.enum(["connect", "cancel", "disconnect"]),
    gohanOrigin: z.string(),
    id: z.uuid(),
  }),
]);

export async function gohanAccount(request: Request): Promise<Response> {
  const config = authConfig();
  const origin = gohanOrigin();
  if (!config) return unavailable();
  const guard = webGuard(request, config.origin);
  if (guard) return guard;
  const lang = requestLanguage(request);
  const text = createTripText(lang);
  if (!origin || !gohanConnectable()) {
    return new Response(failureText("disabled", text), { status: 404, headers: responseHeaders });
  }
  const session = await getSession(request.headers);
  if (!session) return login(request, gohanPath);
  if (request.method === "GET") {
    const current = await gohanAccountStatus(session.id, origin);
    return page(lang, text("grantGohan"), <GohanPage state={current} origin={origin} />, {
      account: true,
    });
  }
  if (request.headers.get("X-PaceNotes-Action") !== "gohan") return rejectionPage(request, 400);
  const fields = await form(request);
  const submitted = action.safeParse(fields && Object.fromEntries(fields));
  if (!submitted.success || submitted.data.gohanOrigin !== origin)
    return rejectionPage(request, 400);
  const input = submitted.data;
  let state: GohanState;
  try {
    switch (input.action) {
      case "verify":
        state = await previewGohan(session.id, origin, input.token);
        break;
      case "connect":
        state = await confirmGohan(session.id, origin, input.id);
        break;
      case "disconnect":
        await disconnectGohan(session.id, origin, input.id);
        state = null;
        break;
      case "cancel":
        await cancelGohan(session.id, origin, input.id);
        state = await gohanAccountStatus(session.id, origin);
        break;
    }
  } catch (error) {
    if (!(error instanceof GohanError)) throw error;
    return new Response(gohanFailure(error.code, text), {
      status: error.code === "conflict" ? 409 : 400,
      headers: { ...responseHeaders, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(
    renderToStaticMarkup(<GohanSettings text={text} state={state} origin={origin} />),
    {
      headers: { ...responseHeaders, "Content-Type": "text/html; charset=utf-8" },
    },
  );
}
