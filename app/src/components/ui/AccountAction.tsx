import { Icon } from "@iconify/react";
import keyIcon from "@iconify-icons/lucide/key";
import logoutIcon from "@iconify-icons/lucide/log-out";
import { useTripText } from "../../features/trip/language";

export function AccountAction({ action }: { action: "keys" | "logout" }) {
  const text = useTripText();
  return (
    <>
      <Icon icon={action === "keys" ? keyIcon : logoutIcon} ssr aria-hidden="true" />
      {text(action === "keys" ? "menuApiKeys" : "webSignOut")}
    </>
  );
}
