import { Icon } from "@iconify/react";
import chevronDownIcon from "@iconify-icons/lucide/chevron-down";
import externalLinkIcon from "@iconify-icons/lucide/external-link";
import type { GohanAccount, GohanPreview } from "../gohan/connection.server";
import { failureText } from "../gohan/messages";
import type { GohanFailure } from "../gohan/model";
import { type TripText, useTripText } from "../trip/language";
import { AccountFrame } from "./GrantPages";

export const gohanPath = "/auth/gohan";
export type GohanState = GohanPreview | GohanAccount | null;

export function gohanFailure(code: GohanFailure, text: TripText) {
  if (code === "connect") return text("grantGohanExpired");
  if (code === "conflict") return text("grantGohanStale");
  return failureText(code, text);
}

type FormProps = { origin: string; disabled?: boolean };
type SettingsProps = FormProps & { state: GohanState };

export function GohanPage({ error, ...settings }: SettingsProps & { error?: string | null }) {
  const text = useTripText();
  return (
    <AccountFrame
      gohan
      heading={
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
      }
    >
      <p data-gohan-origin="">
        <code dir="ltr">{settings.origin}</code>
      </p>
      <p role="alert" hidden={!error} id="account-error" data-failed={text("grantGohanFailed")}>
        {error}
      </p>
      <div data-key-panels="">
        <GohanSettings {...settings} text={text} />
      </div>
    </AccountFrame>
  );
}

function TokenForm({ text, origin, disabled }: FormProps & { text: TripText }) {
  return (
    <form
      method="post"
      action={gohanPath}
      data-account-action="gohan"
      data-token=""
      autoComplete="off"
    >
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
        <button type="submit" data-primary="" disabled={disabled}>
          {text("grantGohanVerify")}
        </button>
      </div>
    </form>
  );
}

export function GohanSettings({
  text,
  state,
  origin,
  disabled = true,
}: SettingsProps & { text: TripText }) {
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
            <form method="post" action={gohanPath} data-account-action="gohan">
              {site}
              <input type="hidden" name="action" value="cancel" />
              <input type="hidden" name="id" value={state.id} />
              <button type="submit" disabled={disabled}>
                {text("cancel")}
              </button>
            </form>
            <form method="post" action={gohanPath} data-account-action="gohan">
              {site}
              <input type="hidden" name="action" value="connect" />
              <input type="hidden" name="id" value={state.id} />
              <button type="submit" data-primary="" disabled={disabled}>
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
                <p role="alert">{gohanFailure(state.error, text)}</p>
              ) : (
                <span data-connected="">{text("connected")}</span>
              )}
            </div>
            <form method="post" action={gohanPath} data-account-action="gohan">
              {site}
              <input type="hidden" name="action" value="disconnect" />
              <input type="hidden" name="id" value={state.id} />
              <button type="submit" disabled={disabled}>
                {text("grantGohanDisconnect")}
              </button>
            </form>
          </div>
          <details open={Boolean(state.error)}>
            <summary>
              {text("grantGohanReplace")}
              <Icon icon={chevronDownIcon} ssr aria-hidden="true" />
            </summary>
            <TokenForm text={text} origin={origin} disabled={disabled} />
          </details>
        </>
      ) : (
        <>
          <h2 id="gohan-heading">{text("grantGohanConnect")}</h2>
          <TokenForm text={text} origin={origin} disabled={disabled} />
        </>
      )}
    </section>
  );
}
