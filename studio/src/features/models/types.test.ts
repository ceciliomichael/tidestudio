import { describe, expect, it } from "vitest";
import { compatibleDraftModels, mtpCompanionModels, runnableModels, sameModelPath, type CatalogModel } from "./types";

function makeModel(overrides: Partial<CatalogModel> = {}): CatalogModel {
  return {
    id: "test",
    name: "Test GGUF",
    path: "test.gguf",
    publisher: "Local",
    category: "LLM",
    architecture: "qwen3",
    parameters: "7B",
    contextLength: "8k",
    contextTokens: 8192,
    sizeBytes: 540,
    gpuLayerCount: 3,
    embeddingLength: 128,
    attentionHeadCount: 4,
    attentionHeadCountKv: 2,
    attentionKeyLength: 32,
    attentionValueLength: 32,
    memoryProfile: {
      layerBytes: [100, 110, 120],
      sharedBytes: 150,
      outputBytes: 60,
      storedBytes: 540,
      hasOutputTensor: true,
    },
    poolingType: null,
    quantization: "Q4_K_M",
    size: "540 B",
    modified: "Today",
    chatTemplate: null,
    tokenizerFingerprint: null,
    supportsMtp: false,
    supportsReasoning: false,
    supportsThinkingToggle: false,
    supportsReasoningEffort: false,
    supportsReasoningPreserve: false,
    supportsVision: false,
    supportsTools: false,
    ...overrides,
  };
}

describe("MTP companions", () => {
  const target = makeModel({ architecture: "llama", supportsMtp: false, tokenizerFingerprint: null });
  const companion = makeModel({ path: "mtp-gemma-4-12b-it-Q8_0.gguf", architecture: "gemma4-assistant", category: "Drafter", tokenizerFingerprint: "other" });

  it("keeps companions out of runnable models while retaining complete MTP models", () => {
    expect(runnableModels([target, companion, makeModel({ supportsMtp: true })])).toHaveLength(2);
  });

  it("allows MTP companions without target support, tokenizer, size or QAT filtering", () => {
    const otherCompanion = { ...companion, path: "gemma-4-31b-it-qat-assistant.gguf" };
    expect(mtpCompanionModels(target, [companion, otherCompanion])).toEqual([companion, otherCompanion]);
    const genericCompanion = { ...companion, architecture: "other-mtp", supportsMtp: true };
    expect(mtpCompanionModels(target, [genericCompanion])).toEqual([genericCompanion]);
  });

  it("recognizes the underscore architecture from the downloaded boxwrench assistant", () => {
    const downloaded = {
      ...companion,
      architecture: "gemma4_assistant",
      path: "gemma-4-12B-it-qat-assistant-MTP-Q8_0.gguf",
      supportsMtp: false,
    };
    expect(mtpCompanionModels(target, [downloaded])).toEqual([downloaded]);
    expect(compatibleDraftModels({ ...target, tokenizerFingerprint: "other" }, [downloaded])).toEqual([]);
    expect(runnableModels([target, downloaded])).toEqual([target]);
  });

  it("excludes ordinary LLMs, non-MTP drafters, self, and non-LLM targets", () => {
    const ordinaryDraft = { ...companion, architecture: "eagle3", supportsMtp: false };
    const fullMtpModel = { ...companion, category: "LLM" as const, supportsMtp: true };
    expect(mtpCompanionModels(target, [ordinaryDraft, fullMtpModel, { ...companion, path: target.path }])).toEqual([]);
    expect(mtpCompanionModels({ ...target, category: "Embedding" }, [companion])).toEqual([]);
  });

  it("preserves exact tokenizer matching for ordinary Draft mode", () => {
    const fingerprintedTarget = { ...target, tokenizerFingerprint: "same" };
    const small = makeModel({ path: "small.gguf", tokenizerFingerprint: "same" });
    expect(compatibleDraftModels(fingerprintedTarget, [small, companion])).toEqual([small]);
    expect(compatibleDraftModels(target, [small])).toEqual([]);
    expect(compatibleDraftModels(fingerprintedTarget, [{ ...small, tokenizerFingerprint: "other" }])).toEqual([]);
  });
});

describe("exact model file identity", () => {
  it("recognizes the selected Windows file across path representations", () => {
    expect(sameModelPath("\\\\?\\D:\\models\\Repo\\model.gguf", "d:/models/repo/model.gguf")).toBe(true);
  });

  it("does not match sibling models, projectors, companions, or the folder", () => {
    const selected = "D:/models/repo/model.gguf";
    for (const other of ["D:/models/repo/other.gguf", "D:/models/repo/mmproj.gguf",
      "D:/models/repo/MTP/assistant.gguf", "D:/models/repo", "D:/models/repo/model.gguf.tidestudio.json"]) {
      expect(sameModelPath(other, selected)).toBe(false);
    }
  });
});
