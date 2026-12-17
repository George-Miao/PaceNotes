import { lazy, memo, Suspense } from "react";

const InlineMarkdown = lazy(() =>
  import("./MarkdownPreview").then(({ InlineMarkdown }) => ({ default: InlineMarkdown })),
);

export const MarkdownExcerpt = memo(function MarkdownExcerpt({ source }: { source: string }) {
  return (
    <Suspense fallback={"\u00a0"}>
      <InlineMarkdown source={source} />
    </Suspense>
  );
});
