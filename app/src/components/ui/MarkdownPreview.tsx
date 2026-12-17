import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmTaskListItemFromMarkdown } from "mdast-util-gfm-task-list-item";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import { gfmTaskListItem } from "micromark-extension-gfm-task-list-item";
import { type ComponentProps, createContext, memo, useContext, useState } from "react";
import ReactMarkdown, { type Options } from "react-markdown";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import type { Plugin } from "unified";
import { useTripText } from "~/features/trip/language";

type ParserData = {
  micromarkExtensions?: unknown[];
  fromMarkdownExtensions?: unknown[];
};

const limitedGfm: Plugin<[]> = function limitedGfm() {
  const data = this.data() as ParserData;
  const micromarkExtensions = data.micromarkExtensions ?? [];
  const fromMarkdownExtensions = data.fromMarkdownExtensions ?? [];
  data.micromarkExtensions = micromarkExtensions;
  data.fromMarkdownExtensions = fromMarkdownExtensions;
  micromarkExtensions.push(
    gfmAutolinkLiteral(),
    gfmStrikethrough({ singleTilde: false }),
    gfmTaskListItem(),
  );
  fromMarkdownExtensions.push(
    gfmAutolinkLiteralFromMarkdown(),
    gfmStrikethroughFromMarkdown(),
    gfmTaskListItemFromMarkdown(),
  );
};

const safeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    a: [...(defaultSchema.attributes?.a ?? []), "target", "rel"],
    input: ["type", "checked", "disabled"],
    li: ["className"],
    ul: ["className"],
  },
};

const markdown = {
  skipHtml: true,
  remarkPlugins: [limitedGfm],
  rehypePlugins: [[rehypeSanitize, safeSchema]],
} satisfies Options;

// Excerpts can sit inside a button. Keep emphasis and labels, not links, controls or image requests.
export function InlineMarkdown({ source }: { source: string }) {
  return (
    <ReactMarkdown
      {...markdown}
      allowedElements={["strong", "em", "del", "code", "img", "br"]}
      unwrapDisallowed
      components={{ img: ({ alt }) => alt, br: () => " " }}
    >
      {source}
    </ReactMarkdown>
  );
}

const InsideLink = createContext(false);

function NoteImage({ src, alt, title }: ComponentProps<"img">) {
  const linked = useContext(InsideLink);
  const text = useTripText();
  const [requested, setRequested] = useState<string>();
  if (!src || typeof src !== "string") return alt;
  if (linked) return alt || text("markdownImage");
  if (requested === src) {
    return <img src={src} alt={alt ?? ""} title={title} referrerPolicy="no-referrer" />;
  }
  return (
    <>
      {alt && `${alt} `}
      <button type="button" className="text-button" onClick={() => setRequested(src)}>
        {text("markdownLoadImage")}
      </button>
    </>
  );
}

export const MarkdownPreview = memo(function MarkdownPreview({ source }: { source: string }) {
  const text = useTripText();
  if (!source.trim()) return <p className="markdown-empty">{text("nothingToPreview")}</p>;
  return (
    <div className="markdown-preview">
      <ReactMarkdown
        {...markdown}
        components={{
          a: ({ children, href, title }) => (
            <a href={href} title={title} target="_blank" rel="noreferrer">
              <InsideLink value={true}>{children}</InsideLink>
            </a>
          ),
          img: NoteImage,
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
});
