import { Icon } from "@iconify/react";
import githubIcon from "@iconify-icons/lucide/github";
import type { ReactNode } from "react";
import { useTripText } from "../../features/trip/language";
import { Brand } from "../ui/Brand";
import { WebAccountLinks } from "../ui/WebAccountLinks";

const repository = "https://github.com/George-Miao/PaceNotes";

export function SiteFrame({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const text = useTripText();
  return (
    <div className="landing">
      <header className="site-header">
        <Brand />
        <nav aria-label={text("siteMainNav")}>
          {signedIn && <WebAccountLinks access="signed-in" returnTo="/" />}
          <a
            className="icon-button"
            href={repository}
            rel="noreferrer"
            aria-label={text("siteRepository")}
          >
            <Icon icon={githubIcon} ssr aria-hidden="true" />
          </a>
        </nav>
      </header>
      {children}
      <footer className="site-footer">
        <div>
          <strong>PaceNotes</strong>
          <span>{text("siteTagline")}</span>
        </div>
        <nav aria-label={text("siteFooterNav")}>
          <a href={repository} rel="noreferrer">
            {text("siteSource")}
          </a>
          <a href="/privacy">{text("sitePrivacy")}</a>
          <a href="/terms">{text("siteTerms")}</a>
          <a href="/license">{text("siteLicense")}</a>
        </nav>
      </footer>
    </div>
  );
}
