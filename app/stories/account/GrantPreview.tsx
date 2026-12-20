import { type ReactNode, useLayoutEffect, useState } from "react";
import { LandingPage } from "~/components/pages/LandingPage";
import sheet from "~/features/auth/GrantPages.module.css?inline";

export function GrantPreview({
  account = false,
  children,
  onSubmit,
}: {
  account?: boolean;
  children: ReactNode;
  onSubmit?: (form: HTMLFormElement, submitter: HTMLElement | null) => void;
}) {
  const [signedOut, setSignedOut] = useState(false);
  useLayoutEffect(() => {
    if (signedOut) return;
    const body = document.body;
    if (account) {
      body.setAttribute("data-account", "");
      return () => body.removeAttribute("data-account");
    }
    // Standalone consent documents inherit their font and padding from the grant sheet.
    const font = body.style.font;
    const fullscreen = body.classList.contains("sb-main-fullscreen");
    body.style.font = "inherit";
    body.classList.remove("sb-main-fullscreen");
    return () => {
      body.style.font = font;
      if (fullscreen) body.classList.add("sb-main-fullscreen");
    };
  }, [account, signedOut]);

  if (signedOut) return <LandingPage access="anonymous" />;
  return (
    <div
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.target;
        if (!(form instanceof HTMLFormElement)) return;
        if (form.getAttribute("action") === "/auth/logout") {
          setSignedOut(true);
          return;
        }
        const { nativeEvent } = event;
        onSubmit?.(form, nativeEvent instanceof SubmitEvent ? nativeEvent.submitter : null);
      }}
    >
      <style>{sheet}</style>
      {children}
    </div>
  );
}
