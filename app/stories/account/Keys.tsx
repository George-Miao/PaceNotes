import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { AccountPage } from "~/features/auth/GrantPages";
import type { GrantEntry } from "~/features/auth/grants.server";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import { desktop, grants } from "./fixtures";
import { GrantPreview } from "./GrantPreview";

function receipt(id: string) {
  return `pn_key_${id}.storybook-example-not-a-valid-key`;
}

export function Keys({
  scenario,
  initial = grants,
  gohan = true,
}: {
  scenario: string;
  initial?: GrantEntry[];
  gohan?: boolean;
}) {
  const text = useTripText();
  const language = useUiLanguage();
  const expiryFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }),
    [language],
  );
  const [entries, setEntries] = useState(initial);
  const [issued, setIssued] = useState(scenario === "Key issued" ? receipt(desktop.id) : null);
  const [error, setError] = useState(scenario === "Error" ? text("grantRequestFailed") : null);

  function submit(form: HTMLFormElement) {
    if (scenario === "Loading") return;
    const data = new FormData(form);
    setError(null);
    if (data.get("action") === "revoke") {
      flushSync(() => {
        setIssued(null);
        setEntries(entries.filter(({ id }) => id !== data.get("id")));
      });
      document.getElementById("key-results")?.focus();
      return;
    }
    const name = String(data.get("name")).trim();
    if (!name) {
      setError(text("grantInvalidKey"));
      return;
    }
    const id = crypto.randomUUID();
    const expiresAt = Date.now() + Number(data.get("days")) * 86_400_000;
    flushSync(() => {
      setEntries([{ id, name, expiresAt, active: true, redirect_uri: null }, ...entries]);
      setIssued(receipt(id));
    });
    form.reset();
    document.getElementById("key-receipt")?.focus();
  }

  return (
    <GrantPreview account onSubmit={submit}>
      <AccountPage
        gohan={gohan}
        entries={entries}
        enabled={scenario !== "External access off"}
        disabled={scenario === "Loading"}
        issued={issued}
        error={error}
        expiryFormat={expiryFormat}
      />
    </GrantPreview>
  );
}
