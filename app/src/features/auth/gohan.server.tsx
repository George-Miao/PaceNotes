import { Icon } from "@iconify/react";
import chevronDownIcon from "@iconify-icons/lucide/chevron-down";
import externalLinkIcon from "@iconify-icons/lucide/external-link";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { gohanConnectable, gohanOrigin } from "../gohan/config.server";
import {
  cancelGohan,
  confirmGohan,
  disconnectGohan,
  type GohanAccount,
  type GohanPreview,
  gohanAccountStatus,
  previewGohan,
} from "../gohan/connection.server";
import { failureText } from "../gohan/messages";
import type { GohanFailure } from "../gohan/model";
import { GohanError } from "../gohan/service.server";
import { requestLanguage } from "../trip/browser-language";
import { createTripText, type TripText } from "../trip/language";
import { authConfig } from "./config.server";
import { page, rejectionPage } from "./grant-pages.server";
import { form, login, responseHeaders, unavailable, webGuard } from "./oauth.server";
import { getSession } from "./session.server";

const path = "/auth/gohan";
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

type State = GohanPreview | GohanAccount | null;

function failure(code: GohanFailure, text: TripText) {
  if (code === "connect") return text("grantGohanExpired");
  if (code === "conflict") return text("grantGohanStale");
  return failureText(code, text);
}

function TokenForm({ text, origin }: { text: TripText; origin: string }) {
  return (
    <form method="post" action={path} data-account-action="gohan" data-token="" autoComplete="off">
      <input type="hidden" name="gohanOrigin" value={origin} />
      <input type="hidden" name="action" value="verify" />
      <div data-links="">
        <a href={`${origin}/auth/login?next=%2Fsettings`} target="_blank" rel="noreferrer">
          {text("grantGohanTelegram")}
          <Icon icon={externalLinkIcon} ssr aria-hidden="true" />
        </a>
        <a href={`${origin}/settings`} target="_blank" rel="noreferrer">
          {text("grantGohanSettings")}
          <Icon icon={externalLinkIcon} ssr aria-hidden="true" />
        </a>
      </div>
      <label htmlFor="gohan-token">{text("grantGohanToken")}</label>
      <div data-verify="">
        <input
          id="gohan-token"
          type="password"
          name="token"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={128}
          required
        />
        <button type="submit" data-primary="" disabled>
          {text("grantGohanVerify")}
        </button>
      </div>
    </form>
  );
}

function Settings({ text, state, origin }: { text: TripText; state: State; origin: string }) {
  const site = <input type="hidden" name="gohanOrigin" value={origin} />;
  const author = state && (
    <strong>
      <bdi>{state.user.name}</bdi> <code dir="ltr">#{state.user.id}</code>
    </strong>
  );
  return (
    <section id="gohan-results" data-gohan="" tabIndex={-1} aria-labelledby="gohan-heading">
      {state && "grants" in state ? (
        <>
          <h2 id="gohan-heading">
            {text("grantGohanAuthor")} {author}
          </h2>
          {state.previous && (
            <p>
              {text("grantGohanReplaces")} <bdi>{state.previous}</bdi>
            </p>
          )}
          {state.grants.length ? (
            <>
              <p>{text("grantGohanResume")}</p>
              <ul>
                {state.grants.map((grant) => (
                  <li key={grant.id}>
                    <strong>
                      <bdi>{grant.name}</bdi>
                    </strong>
                    {grant.redirect_uri && (
                      <div>
                        {text("grantRedirect")}{" "}
                        <code dir="ltr">{new URL(grant.redirect_uri).host}</code>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <p>{text("grantGohanScope")}</p>
              <a href="/auth/account">{text("grantCredentials")}</a>
            </>
          ) : (
            <p>{text("grantGohanNoAccess")}</p>
          )}
          <div data-confirmation="">
            <form method="post" action={path} data-account-action="gohan">
              {site}
              <input type="hidden" name="action" value="cancel" />
              <input type="hidden" name="id" value={state.id} />
              <button type="submit" disabled>
                {text("cancel")}
              </button>
            </form>
            <form method="post" action={path} data-account-action="gohan">
              {site}
              <input type="hidden" name="action" value="connect" />
              <input type="hidden" name="id" value={state.id} />
              <button type="submit" data-primary="" disabled>
                {text(state.previous ? "grantGohanReplace" : "grantGohanConnect")}
              </button>
            </form>
          </div>
        </>
      ) : state ? (
        <>
          <div data-connection="">
            <div>
              <h2 id="gohan-heading">{author}</h2>
              {state.error ? (
                <p role="alert">{failure(state.error, text)}</p>
              ) : (
                <span data-connected="">{text("connected")}</span>
              )}
            </div>
            <form method="post" action={path} data-account-action="gohan">
              {site}
              <input type="hidden" name="action" value="disconnect" />
              <input type="hidden" name="id" value={state.id} />
              <button type="submit" disabled>
                {text("grantGohanDisconnect")}
              </button>
            </form>
          </div>
          <details open={Boolean(state.error)}>
            <summary>
              {text("grantGohanReplace")}
              <Icon icon={chevronDownIcon} ssr aria-hidden="true" />
            </summary>
            <TokenForm text={text} origin={origin} />
          </details>
        </>
      ) : (
        <>
          <h2 id="gohan-heading">{text("grantGohanConnect")}</h2>
          <TokenForm text={text} origin={origin} />
        </>
      )}
    </section>
  );
}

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
  if (!session) return login(request, path);
  if (request.method === "GET") {
    const current = await gohanAccountStatus(session.id, origin);
    return page(
      lang,
      text("grantGohan"),
      <>
        <p data-gohan-origin="">
          <code dir="ltr">{origin}</code>
        </p>
        <p role="alert" hidden id="account-error" data-failed={text("grantGohanFailed")} />
        <div data-key-panels="">
          <Settings text={text} state={current} origin={origin} />
        </div>
      </>,
      {
        account: true,
        heading: (
          <a
            data-gohan-project=""
            href="https://github.com/KiriKira/gohan"
            target="_blank"
            rel="noreferrer"
            title={text("heroGithub")}
          >
            <img src="/gohan.svg" width="32" height="32" alt="" />
            {text("grantGohan")}
            <Icon icon={externalLinkIcon} width={16} ssr aria-hidden="true" />
          </a>
        ),
      },
    );
  }
  if (request.headers.get("X-PaceNotes-Action") !== "gohan") return rejectionPage(request, 400);
  const fields = await form(request);
  const submitted = action.safeParse(fields && Object.fromEntries(fields));
  if (!submitted.success || submitted.data.gohanOrigin !== origin)
    return rejectionPage(request, 400);
  const input = submitted.data;
  let state: State;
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
    return new Response(failure(error.code, text), {
      status: error.code === "conflict" ? 409 : 400,
      headers: { ...responseHeaders, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(
    renderToStaticMarkup(<Settings text={text} state={state} origin={origin} />),
    {
      headers: { ...responseHeaders, "Content-Type": "text/html; charset=utf-8" },
    },
  );
}
