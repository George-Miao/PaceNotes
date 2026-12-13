import type { ReactNode } from "react";
import { Brand } from "~/components/ui/Brand";
import { useTripText } from "~/features/trip/language";

export function StaticPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  const text = useTripText();
  return (
    <main className="static-page">
      <header className="site-header">
        <Brand />
        <a href="/">{text("webBackHome")}</a>
      </header>
      <article>
        <span className="eyebrow">PaceNotes</span>
        <h1>{title}</h1>
        <p className="lead">{intro}</p>
        {children}
      </article>
      <footer className="site-footer">
        <a href="/privacy">{text("sitePrivacy")}</a>
        <a href="/terms">{text("siteTerms")}</a>
        <a href="/license">{text("siteLicense")}</a>
      </footer>
    </main>
  );
}
