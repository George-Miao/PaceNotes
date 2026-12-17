import { Icon } from "@iconify/react";
import keyIcon from "@iconify-icons/lucide/key";
import logoutIcon from "@iconify-icons/lucide/log-out";
import utensilsIcon from "@iconify-icons/lucide/utensils";
import { useTripText } from "../../features/trip/language";

const actions = {
  keys: { icon: keyIcon, label: "menuApiKeys" },
  gohan: { icon: utensilsIcon, label: "grantGohan" },
  logout: { icon: logoutIcon, label: "webSignOut" },
} as const;

export function AccountAction({ action }: { action: keyof typeof actions }) {
  const text = useTripText();
  const { icon, label } = actions[action];
  return (
    <>
      <Icon icon={icon} ssr aria-hidden="true" />
      {text(label)}
    </>
  );
}
