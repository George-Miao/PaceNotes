import { Icon } from "@iconify/react";
import userIcon from "@iconify-icons/lucide/user";
import { lazy, Suspense } from "react";
import { useTripText } from "~/features/trip/language";
import type { WebAccess } from "~/features/trip/web-access.server";

const AccountMenu = lazy(() => import("./AccountMenu"));

export function WebAccountLinks({ access, returnTo }: { access: WebAccess; returnTo: string }) {
  const text = useTripText();
  if (access === "unconfigured") return null;
  if (access === "anonymous") {
    return (
      <a className="secondary-button" href={`/auth/login?returnTo=${encodeURIComponent(returnTo)}`}>
        {text("webSignIn")}
      </a>
    );
  }
  return (
    <Suspense
      fallback={
        <a className="icon-button" href="/auth/account" aria-label={text("grantAccount")}>
          <Icon icon={userIcon} ssr aria-hidden="true" />
        </a>
      }
    >
      <AccountMenu />
    </Suspense>
  );
}
