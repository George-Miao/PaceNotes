import { Icon } from "@iconify/react";
import keyIcon from "@iconify-icons/lucide/key";
import trashIcon from "@iconify-icons/lucide/trash-2";
import userIcon from "@iconify-icons/lucide/user";
import type { ReactNode } from "react";
import { SiteFrame } from "../../components/pages/SiteFrame";
import { AccountAction } from "../../components/ui/AccountAction";
import { useTripText } from "../trip/language";
import type { GrantEntry } from "./grants.server";

function AccountNavigation({ gohan }: { gohan: boolean }) {
  const label = useTripText()("grantAccount");
  return (
    <>
      <button
        type="button"
        className="icon-button user-menu-trigger"
        popoverTarget="account-menu"
        aria-label={label}
        title={label}
      >
        <Icon icon={userIcon} ssr aria-hidden="true" />
      </button>
      <div id="account-menu" popover="auto" className="user-menu">
        <a href="/auth/account">
          <AccountAction action="keys" />
        </a>
        {gohan && (
          <a href="/auth/gohan">
            <AccountAction action="gohan" />
          </a>
        )}
        <form method="post" action="/auth/logout">
          <button type="submit">
            <AccountAction action="logout" />
          </button>
        </form>
      </div>
    </>
  );
}

export function AccountFrame({
  gohan,
  heading,
  children,
}: {
  gohan: boolean;
  heading: ReactNode;
  children: ReactNode;
}) {
  return (
    <SiteFrame account={<AccountNavigation gohan={gohan} />}>
      <main>
        <h1>{heading}</h1>
        {children}
      </main>
    </SiteFrame>
  );
}

function GrantFrame({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <main>
      <header>
        <a href="/">PaceNotes</a>
      </header>
      <h1>{heading}</h1>
      {children}
    </main>
  );
}

export function RejectionPage({ message }: { message: "grantRejected" | "grantInvalidKey" }) {
  const text = useTripText();
  return (
    <GrantFrame heading={text(message)}>
      <a href="/auth/account">{text("grantAccount")}</a>
    </GrantFrame>
  );
}

export function ConsentPage({
  path,
  client,
  callback,
  gohan,
}: {
  path: string;
  client: string;
  callback: URL;
  gohan: boolean;
}) {
  const text = useTripText();
  return (
    <GrantFrame heading={text("grantConsent")}>
      <dl>
        <dt>{text("grantClient")}</dt>
        <dd>
          <bdi>{client}</bdi>
        </dd>
        <dt>{text("grantRedirect")}</dt>
        <dd>
          <code dir="ltr">{callback.host}</code>
        </dd>
      </dl>
      <p>{text("grantPermissions")}</p>
      {gohan && <p>{text("grantGohanScope")}</p>}
      <form method="post" action={path}>
        <button type="submit" name="decision" value="deny">
          {text("grantDeny")}
        </button>{" "}
        <button type="submit" name="decision" value="allow" data-primary="">
          {text("grantAllow")}
        </button>
      </form>
    </GrantFrame>
  );
}

// Native account forms stay disabled until the submit handler is installed.
export function AccountPage({
  entries,
  enabled,
  gohan,
  disabled = true,
  issued = null,
  error,
  expiryFormat,
}: {
  entries: GrantEntry[];
  enabled: boolean;
  gohan: boolean;
  disabled?: boolean;
  issued?: string | null;
  error?: string | null;
  expiryFormat?: Intl.DateTimeFormat;
}) {
  const text = useTripText();
  return (
    <AccountFrame gohan={gohan} heading={text("grantApiKey")}>
      <p
        role="alert"
        hidden={!error}
        id="account-error"
        data-invalid={text("grantInvalidKey")}
        data-failed={text("grantRequestFailed")}
      >
        {error}
      </p>
      <div data-key-panels="">
        <section aria-labelledby="create-key">
          <h2 id="create-key">{text("grantNewKey")}</h2>
          {enabled ? (
            <>
              <form
                method="post"
                action="/auth/account"
                data-account-action="keys"
                data-create-key=""
              >
                <input type="hidden" name="action" value="create" />
                <label>
                  {text("grantName")}
                  <input type="text" name="name" maxLength={100} required autoComplete="off" />
                </label>
                <label>
                  {text("grantDays")}
                  <input type="number" name="days" min="1" max="365" defaultValue="90" required />
                </label>
                <button type="submit" data-primary="" disabled={disabled}>
                  {text("grantNewKey")}
                </button>
              </form>
              <p data-freshness="">{text("grantFreshness")}</p>
            </>
          ) : (
            <p>{text("grantDisabled")}</p>
          )}
          <KeyReceipt issued={issued} />
        </section>
        <ExistingKeys entries={entries} disabled={disabled} expiryFormat={expiryFormat} />
      </div>
    </AccountFrame>
  );
}

export function KeyReceipt({ issued }: { issued: string | null }) {
  const text = useTripText();
  return (
    <div id="key-receipt" hidden={!issued} tabIndex={-1}>
      {issued && (
        <>
          <p>{text("grantSecret")}</p>
          <code id="issued-key" dir="ltr">
            {issued}
          </code>
        </>
      )}
    </div>
  );
}

export function ExistingKeys({
  entries,
  disabled = true,
  expiryFormat,
}: {
  entries: GrantEntry[];
  disabled?: boolean;
  expiryFormat?: Intl.DateTimeFormat | undefined;
}) {
  const text = useTripText();
  return (
    <section id="key-results" aria-labelledby="credentials" tabIndex={-1}>
      <h2 id="credentials">
        {text(
          entries.some((entry) => entry.redirect_uri) ? "grantCredentials" : "grantExistingKeys",
        )}
      </h2>
      {entries.length > 0 ? (
        <ul>
          {entries.map((entry) => {
            const expires = new Date(entry.expiresAt).toISOString();
            const revoke = text("grantRevoke", { name: entry.name });
            return (
              <li key={entry.id} data-credential="">
                <div>
                  <strong>
                    <bdi>{entry.name}</bdi>
                  </strong>
                  {entry.redirect_uri && (
                    <div>
                      {text("grantRedirect")}{" "}
                      <code dir="ltr">{new URL(entry.redirect_uri).host}</code>
                    </div>
                  )}
                </div>
                <div>
                  {text("grantExpires")}{" "}
                  <time dateTime={expires}>{expiryFormat?.format(entry.expiresAt) ?? expires}</time>
                </div>
                <form method="post" action="/auth/account" data-account-action="keys">
                  <input type="hidden" name="action" value="revoke" />
                  <input type="hidden" name="id" value={entry.id} />
                  <button
                    type="submit"
                    className="icon-button danger-icon"
                    aria-label={revoke}
                    title={revoke}
                    disabled={disabled}
                  >
                    <Icon icon={trashIcon} ssr aria-hidden="true" />
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="empty-state">
          <Icon icon={keyIcon} ssr aria-hidden="true" />
          <strong>{text("grantNoKeys")}</strong>
        </div>
      )}
    </section>
  );
}
