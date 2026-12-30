import { openUrl } from "@tauri-apps/plugin-opener";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { Markdown, MarkdownImage, MarkdownLink } from "../../components/ui/components/markdown/Markdown";
import { MarkdownRenderContext, markdownRenderers } from "../../components/ui/components/markdown/parser/renderers";
import layout from "../../components/ui/components/markdown/Markdown.module.css";
import tableStyles from "../../components/ui/components/table/Table.module.css";
import type { HuggingFaceRepoDetails } from "./types";

type HastNode = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  value?: string;
  children?: HastNode[];
};

function readmeMarkdown(readme: string | null) {
  if (!readme) return "";
  const lines = readme.split("\n");
  if (lines[0]?.trim() !== "---") return readme;

  const end = lines.findIndex(
    (line, index) => index > 0 && line.trim() === "---",
  );
  return end >= 0 ? lines.slice(end + 1).join("\n").trim() : readme;
}

function hasLinkedImage(node: HastNode, insideLink = false): boolean {
  const isLink = node.type === "element" && node.tagName === "a";
  if (node.type === "element" && node.tagName === "img" && insideLink) {
    return true;
  }

  return (
    node.children?.some((child) =>
      hasLinkedImage(child, insideLink || isLink),
    ) ?? false
  );
}

function hasMeaningfulText(node: HastNode): boolean {
  if (node.type === "text") {
    return Boolean(node.value?.trim());
  }
  return node.children?.some(hasMeaningfulText) ?? false;
}

function isWhitespaceNode(node: HastNode) {
  return node.type === "text" && !node.value?.trim();
}

function isBadgeBlock(node: HastNode) {
  return hasLinkedImage(node) && !hasMeaningfulText(node);
}

function groupReadmeBadgeRows() {
  return (tree: HastNode) => {
    const visit = (node: HastNode) => {
      node.children?.forEach(visit);
      if (!node.children?.length) return;

      const grouped: HastNode[] = [];
      let index = 0;

      while (index < node.children.length) {
        const child = node.children[index];
        if (!isBadgeBlock(child)) {
          grouped.push(child);
          index += 1;
          continue;
        }

        const badges: HastNode[] = [child];
        let cursor = index + 1;
        while (cursor < node.children.length) {
          const next = node.children[cursor];
          if (isWhitespaceNode(next)) {
            cursor += 1;
            continue;
          }
          if (!isBadgeBlock(next)) break;
          badges.push(next);
          cursor += 1;
        }

        grouped.push({
          type: "element",
          tagName: "div",
          properties: { className: ["download-readme__badge-row"] },
          children: badges,
        });
        index = cursor;
      }

      node.children = grouped;
    };

    visit(tree);
  };
}

function resolveReadmeUrl(
  repo: HuggingFaceRepoDetails,
  value: string | undefined,
  kind: "link" | "image",
) {
  if (!value) return undefined;
  const raw = value.trim();
  if (!raw) return undefined;

  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) return "https:" + raw;
  if (kind === "link" && /^(?:mailto|tel):/i.test(raw)) return raw;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return undefined;
  if (kind === "link" && raw.startsWith("#")) return raw;

  const origin =
    repo.source === "modelscope"
      ? "https://modelscope.cn"
      : "https://huggingface.co";
  if (raw.startsWith("/")) {
    return new URL(raw, origin).toString();
  }

  if (repo.source === "huggingface") {
    const mode = kind === "image" ? "resolve" : "blob";
    return new URL(
      raw,
      `https://huggingface.co/${repo.repoId}/${mode}/main/README.md`,
    ).toString();
  }

  const relative = new URL(raw, "https://modelscope.local/README.md");
  let filePath = relative.pathname.replace(/^\//, "");
  try {
    filePath = decodeURIComponent(filePath);
  } catch {
    // Keep the already-encoded path if it contains malformed percent escapes.
  }
  const asset = new URL(
    `https://modelscope.cn/api/v1/models/${repo.repoId}/repo`,
  );
  asset.searchParams.set("Revision", "master");
  asset.searchParams.set("FilePath", filePath);
  return asset.toString();
}

// Repository-provided HTML is untrusted. Use a sanitized AST only for
// cards with markup that the shared Markdown component deliberately skips.
export function needsSanitizedModelCard(content: string) {
  return /<!--|<\/?[A-Za-z][A-Za-z0-9-]*(?:\s|\/?>)|\]\(\s*\/\//.test(content);
}

const renderOptions = {
  headingAnchors: false,
  extensions: { directives: false, diagrams: false, math: false },
  codeOptions: { lightweight: true },
  tableOptions: { variant: "outline" as const, density: "compact" as const },
};

export function ModelCardMarkdown({ repo }: { repo: HuggingFaceRepoDetails }) {
  const content = readmeMarkdown(repo.readme);
  if (!content) return <p>No README content is available for this repository.</p>;

  // ReactMarkdown and the shared parser have already sanitized their input.
  // Resolve relative paths against the source repository, not the Tauri page.
  const links: Components = {
    a: ({ node: _, href, ...props }) => {
      let url: string | undefined;
      try { url = resolveReadmeUrl(repo, href, "link"); } catch { /* Ignore bad URLs. */ }
      if (!url) return <span>{props.children}</span>;
      if (url.startsWith("#")) return <MarkdownLink {...props} href={url} />;
      if (!/^https?:\/\//i.test(url) && !/^(?:mailto|tel):/i.test(url)) return <span>{props.children}</span>;
      return (
        <MarkdownLink
          {...props}
          href={url}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => {
            event.preventDefault();
            void openUrl(url).catch(() => {/* Do not navigate the app on failure. */});
          }}
        />
      );
    },
    img: ({ node: _, src, ...props }) => {
      let url: string | undefined;
      try { url = resolveReadmeUrl(repo, src, "image"); } catch { /* Ignore bad URLs. */ }
      return <MarkdownImage {...props} src={url} preview={false} />;
    },
  };

  if (!needsSanitizedModelCard(content)) {
    return <Markdown content={content} variant="compact" {...renderOptions} components={links} />;
  }

  return (
    <div className={layout.markdown} data-variant="compact">
      <MarkdownRenderContext.Provider value={renderOptions}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeRaw, rehypeSanitize, groupReadmeBadgeRows]}
          components={{
            ...markdownRenderers,
            // HTML tables may have captions, multiple header rows or row/colspans.
            // Reuse the table styling without flattening their actual structure.
            table: ({ node: _, ...props }) => (
              <div className={tableStyles.wrap} data-variant="outline" data-ss-scrollbar-host="">
                <div className={tableStyles.scroll}>
                  <table {...props} className={tableStyles.table} data-density="compact" />
                </div>
              </div>
            ),
            // Keep any sanitized HTML controls non-interactive; task-list items
            // retain their checked state without granting the card form actions.
            input: ({ node: _, checked, type }) =>
              type === "checkbox" ? <input type="checkbox" checked={checked} disabled readOnly /> : null,
            ...links,
          }}
        >
          {content}
        </ReactMarkdown>
      </MarkdownRenderContext.Provider>
    </div>
  );
}
