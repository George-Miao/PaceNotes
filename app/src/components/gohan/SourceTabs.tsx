import { Tabs } from "@base-ui/react/tabs";
import { Icon } from "@iconify/react";
import pencilIcon from "@iconify-icons/lucide/pencil";
import type { Ref } from "react";
import { useTripText } from "~/features/trip/language";
import styles from "./SourceTabs.module.css";

export function SourceTabs({
  label,
  sources,
}: {
  label: string;
  sources?: { google: boolean; gohan: boolean; edit: boolean; googleRef: Ref<HTMLButtonElement> };
}) {
  const text = useTripText();
  const google = text("googlePlaces");
  const gohan = text("grantGohan");
  return (
    <Tabs.List
      className={sources ? `planner-source-tabs ${styles.icons}` : styles.tabs}
      aria-label={label}
    >
      {(!sources || sources.google) && (
        <Tabs.Tab ref={sources?.googleRef} value="google" title={sources ? google : undefined}>
          {sources ? <img src="/google.png" alt={google} width="20" height="20" /> : google}
        </Tabs.Tab>
      )}
      {(!sources || sources.gohan) && (
        <Tabs.Tab value="gohan" title={sources ? gohan : undefined}>
          {sources ? <img src="/gohan.svg" alt={gohan} width="20" height="20" /> : gohan}
        </Tabs.Tab>
      )}
      {sources?.edit && (
        <Tabs.Tab value="edit" title={text("edit")} aria-label={text("edit")}>
          <Icon icon={pencilIcon} width={19} height={19} />
        </Tabs.Tab>
      )}
      {sources && <Tabs.Indicator className={styles.indicator} />}
    </Tabs.List>
  );
}
