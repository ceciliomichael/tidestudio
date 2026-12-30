import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ModelCardMarkdown, needsSanitizedModelCard } from "./ModelCardMarkdown";
import type { HuggingFaceRepoDetails } from "./types";

function renderCard(readme: string, source: HuggingFaceRepoDetails["source"] = "huggingface") {
  const repo: HuggingFaceRepoDetails = {
    source, repoId: "author/model", author: "author", downloads: 0, likes: 0,
    lastModified: null, pipelineTag: null, tags: [], visionCapable: false,
    files: [], readme,
  };
  return renderToStaticMarkup(createElement(ModelCardMarkdown, { repo }));
}

it("uses the standard compact Markdown renderer and resolves model-card assets", () => {
  const content = "---\ntitle: Model\n---\n# Overview\n\n[Docs](guide.md)\n\n![Preview](image.png)\n\n| Data | Score |\n| --- | --- |\n| test | 1 |";
  expect(needsSanitizedModelCard(content)).toBe(false);
  const output = renderCard(content);
  expect(output).toContain('data-variant="compact"');
  expect(output).toContain('data-density="compact"');
  expect(output).toContain("https://huggingface.co/author/model/blob/main/guide.md");
  expect(output).toContain("https://huggingface.co/author/model/resolve/main/image.png");
  expect(output).not.toContain("title: Model");
  expect(renderCard("![Preview](my%20file.png)", "modelscope")).toContain("FilePath=my+file.png");
});

it("preserves legitimate HTML layouts with sanitized attributes and grouped linked badges", () => {
  const readme = [
    '<div><a href="guide.md"><img src="badge.png" alt="Badge" /></a></div>',
    '<table><caption>Benchmark</caption><thead><tr><th colspan="2">Score</th></tr></thead>',
    '<tbody><tr><td>A</td><td>B</td></tr></tbody></table>',
    '<img src="picture.png" onerror="alert(1)" alt="Example" />',
    '<a href="javascript:alert(1)">Bad link</a><script>alert("unsafe")</script>',
  ].join("\n\n");
  expect(needsSanitizedModelCard(readme)).toBe(true);
  const output = renderCard(readme);
  expect(output).toContain("download-readme__badge-row");
  expect(output).toContain("Benchmark");
  expect(output).toContain('colSpan="2"');
  expect(output).toContain("https://huggingface.co/author/model/resolve/main/badge.png");
  expect(output).not.toContain("javascript:");
  expect(output).not.toContain("onerror");
  expect(output).not.toContain("<script>");
  expect(output).not.toContain('alert("unsafe")');
});

it("accepts public protocol-relative images through the sanitized adapter", () => {
  const content = "![CDN](//example.com/badge.png)";
  expect(needsSanitizedModelCard(content)).toBe(true);
  expect(renderCard(content)).toContain('src="https://example.com/badge.png"');
});
