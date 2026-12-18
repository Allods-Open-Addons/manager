import React from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import raw from "rehype-raw";
import sanitize from "rehype-sanitize";

// Parse embedded HTML into nodes before filtering. Never pass markup to innerHTML.
const policy = {
  tagNames:
    "h1 h2 h3 h4 h5 h6 p br hr div span strong b i em s del u mark kbd sub sup blockquote ul ol li dl dt dd pre code table thead tbody tfoot tr th td caption a img details summary".split(
      " ",
    ),
  attributes: {
    a: ["href", "title"],
    img: ["src", "alt", "title"],
    ol: ["start"],
    th: ["align"],
    td: ["align"],
  },
  protocols: { href: ["https"], src: [] },
  strip:
    "script style iframe frame frameset object embed svg math form template noscript video audio canvas head textarea select button".split(
      " ",
    ),
  required: {},
  ancestors: {},
  clobber: ["id", "name"],
};
export default function Readme({ a }: { a: { readme: string } }) {
  return (
    <div className="read">
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[raw, [sanitize, policy]]}
        components={{
          a: ({ children }) => <span>{children}</span>,
          img: () => null,
          table: ({ children }) => (
            <div className="tableScroll">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {a.readme || ""}
      </Markdown>
    </div>
  );
}
