import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createDefaultModelConfig } from "../../lib/config";
import { ModelInspector } from "./ModelInspector";
import { ModelLibrary } from "./ModelLibrary";
import { ModelLoadTab } from "./ModelLoadTab";
import type { CatalogModel } from "./types";

const model: CatalogModel = {
  id: "local", name: "Local GGUF", path: "D:/models/demo/workbench/Q4.gguf", publisher: "Demo",
  category: "LLM", architecture: "llama", parameters: "8B", contextLength: "8k", size: "4 GB",
  quantization: "Q4", modified: "", contextTokens: 8192, sizeBytes: 4_000_000_000, gpuLayerCount: 31,
  embeddingLength: null, attentionHeadCount: null, attentionHeadCountKv: null, attentionKeyLength: null,
  attentionValueLength: null, memoryProfile: null, poolingType: null, chatTemplate: null,
  tokenizerFingerprint: null, supportsMtp: false, supportsReasoning: false, supportsThinkingToggle: false,
  supportsReasoningEffort: false, supportsReasoningPreserve: false, supportsVision: false, supportsTools: false,
};
const config = createDefaultModelConfig();
const noop = () => {};

describe("Models renderer", () => {
  it("keeps each model's selector, data and actions together inside one table row", () => {
    const html = renderToStaticMarkup(
      createElement(ModelLibrary, { models: [model], selectedId: model.id, onSelect: noop, onDelete: async () => {} }),
    );
    const row = html.match(/<tbody>(.*?)<\/tbody>/s)?.[1] ?? "";
    expect(row.match(/<tr\b/g)).toHaveLength(1);
    expect(row.match(/<td\b/g)).toHaveLength(8);
    expect(row).toContain('aria-pressed="true"');
    expect(row).toContain('aria-label="Actions for Q4"');
    expect(row).toContain(model.publisher);
  });

  it("starts with the selected model's information, not hidden load controls", () => {
    const html = renderToStaticMarkup(
      createElement(ModelInspector, { selectedModel: model, config, availableModels: [model], onChange: noop }),
    );
    expect(html).toContain('role="group" aria-label="Model inspector"');
    expect(html.match(/aria-pressed=/g)).toHaveLength(3);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain("<dt>File</dt>");
    expect(html).toContain("Q4.gguf");
    expect(html).not.toContain('type="range"');
  });

  it("binds the accessible GPU slider to the selected GGUF's real layer count", () => {
    const html = renderToStaticMarkup(
      createElement(ModelLoadTab, { model, config: { ...config, gpuLayers: 7 }, availableModels: [model], onChange: noop }),
    );
    const slider = html.match(/<input\b[^>]*type="range"[^>]*>/)?.[0] ?? "";
    expect(slider).toContain('aria-label="GPU Offload slider"');
    expect(slider).toContain('max="31"');
    expect(slider).toContain('value="7"');
  });
});
