import { Icon } from "@iconify/react";
import keyIcon from "@iconify-icons/lucide/key";
import logoutIcon from "@iconify-icons/lucide/log-out";
import userIcon from "@iconify-icons/lucide/user";
import { useId, useState } from "react";
import { useTripText } from "~/features/trip/language";
import type { WebAccess } from "~/features/trip/web-access.server";

export function WebAccountLinks({ access, returnTo }: { access: WebAccess; returnTo: string }) {
  const text = useTripText();
  const menuId = useId();
  const [logoutFailed, setLogoutFailed] = useState(false);
  if (access === "unconfigured") return null;
  if (access === "anonymous") {
    return (
      <a className="secondary-button" href={`/auth/login?returnTo=${encodeURIComponent(returnTo)}`}>
        {text("webSignIn")}
      </a>
    );
  }
  return (
    <>
      <button
        type="button"
        className="icon-button user-menu-trigger"
        popoverTarget={menuId}
        aria-label={text("grantAccount")}
        title={text("grantAccount")}
      >
        <Icon icon={userIcon} ssr aria-hidden="true" />
      </button>
      <div id={menuId} popover="auto" className="user-menu">
        <a href="/auth/account">
          <Icon icon={keyIcon} ssr aria-hidden="true" />
          {text("menuApiKeys")}
        </a>
        <form
          method="post"
          action="/auth/logout"
          onSubmit={async (event) => {
            // A native POST from a no-referrer trip page has a null Origin.
            // Send only the origin so the logout endpoint can check it.
            if (returnTo === "/") return;
            event.preventDefault();
            try {
              const response = await fetch("/auth/logout", {
                method: "POST",
                referrerPolicy: "origin",
                redirect: "manual",
              });
              if (response.type !== "opaqueredirect") throw new Error();
              window.location.replace("/");
            } catch {
              setLogoutFailed(true);
            }
          }}
        >
          <button type="submit">
            <Icon icon={logoutIcon} ssr aria-hidden="true" />
            {text("webSignOut")}
          </button>
        </form>
        {logoutFailed && <span role="alert">{text("grantRejected")}</span>}
      </div>
    </>
  );
}
