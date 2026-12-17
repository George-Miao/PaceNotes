import { Menu } from "@base-ui/react/menu";
import { Icon } from "@iconify/react";
import userIcon from "@iconify-icons/lucide/user";
import { useLoaderData } from "@tanstack/react-router";
import { useState } from "react";
import { useTripText } from "~/features/trip/language";
import { AccountAction } from "./AccountAction";

export default function AccountMenu() {
  const text = useTripText();
  const { gohanConnectable } = useLoaderData({ from: "__root__" });
  const [failed, setFailed] = useState(false);
  async function signOut() {
    try {
      // Trip pages suppress referrers. Send only the origin for the server's CSRF check.
      const response = await fetch("/auth/logout", {
        method: "POST",
        referrerPolicy: "origin",
        redirect: "manual",
      });
      if (response.type !== "opaqueredirect") throw new Error();
      window.location.replace("/");
    } catch {
      setFailed(true);
    }
  }
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        className="icon-button"
        aria-label={text("grantAccount")}
        title={text("grantAccount")}
      >
        <Icon icon={userIcon} ssr aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="user-menu-positioner" side="bottom" align="end" sideOffset={4}>
          <Menu.Popup className="user-menu" aria-label={text("grantAccount")}>
            <Menu.LinkItem href="/auth/account">
              <AccountAction action="keys" />
            </Menu.LinkItem>
            {gohanConnectable && (
              <Menu.LinkItem href="/auth/gohan">
                <AccountAction action="gohan" />
              </Menu.LinkItem>
            )}
            <Menu.Item
              nativeButton
              render={<button type="button" />}
              closeOnClick={false}
              onClick={signOut}
            >
              <AccountAction action="logout" />
            </Menu.Item>
            {failed && <span role="alert">{text("grantRejected")}</span>}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
