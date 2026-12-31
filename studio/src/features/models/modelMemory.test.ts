import { describe, expect, it } from "vitest";
import { createDefaultModelConfig } from "../../lib/config";
import { estimateModelMemory, formatMemoryBytes, presentRuntimeModelMemory } from "./modelMemory";
import type { CatalogModel } from "./types";

const GiB = 1024 ** 3;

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

describe("model memory estimates", () => {
  it("includes an external MTP companion's weights", () => {
    const model = makeModel();
    const config = { ...createDefaultModelConfig(), gpuLayers: 0, draftGpuLayers: 0, speculativeMode: "mtp" as const, draftModelPath: "assistant.gguf" };
    const estimate = estimateModelMemory(model, config, makeModel({ category: "Drafter" }));
    expect(estimate.cpuWeightsBytes).toBe(1080);
    expect(estimateModelMemory(model, { ...config, draftModelPath: "" }).cpuWeightsBytes).toBe(540);
  });

  it("keeps all weights and KV on CPU with no GPU layers", () => {
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      gpuLayers: 0,
      contextSize: 256,
    });
    expect(estimate.gpuBytes).toBe(0);
    expect(estimate.cpuWeightsBytes).toBe(540);
    expect(estimate.cpuKvBytes).toBe(256 * 3 * 2 * 32 * 2 * 2);
    expect(estimate.modelAndKvBytes).toBe(estimate.cpuBytes);
  });

  it("places the last repeating layers and matching KV on the GPU", () => {
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      gpuLayers: 2,
      contextSize: 256,
    });
    expect(estimate.gpuWeightsBytes).toBe(180);
    expect(estimate.cpuWeightsBytes).toBe(360);
    expect(estimate.gpuKvBytes).toBe(256 * 1 * 2 * 32 * 2 * 2);
    expect(estimate.cpuKvBytes).toBe(256 * 2 * 2 * 32 * 2 * 2);
  });

  it("offloads only the output layer at GPU count one on the pinned runtime", () => {
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      gpuLayers: 1,
      contextSize: 256,
    });
    expect(estimate.gpuWeightsBytes).toBe(60);
    expect(estimate.gpuKvBytes).toBe(0);
  });

  it("keeps KV on CPU when KV offload is disabled", () => {
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      gpuLayers: 2,
      contextSize: 256,
      kvCacheOffload: false,
    });
    expect(estimate.gpuKvBytes).toBe(0);
    expect(estimate.cpuKvBytes).toBe(256 * 3 * 2 * 32 * 2 * 2);
  });

  it("updates the compact GPU and Total values as context length changes", () => {
    const config = { ...createDefaultModelConfig(), gpuLayers: 2 };
    const shorter = estimateModelMemory(makeModel(), { ...config, contextSize: 256 });
    const longer = estimateModelMemory(makeModel(), { ...config, contextSize: 512 });
    expect(longer.gpuBytes).toBeGreaterThan(shorter.gpuBytes!);
    expect(longer.modelAndKvBytes).toBeGreaterThan(shorter.modelAndKvBytes!);
    expect(longer.modelAndKvBytes! - shorter.modelAndKvBytes!).toBe(
      256 * 3 * 2 * 32 * 2 * 2,
    );
  });

  it("accounts for one-token context increases at a KV allocation boundary", () => {
    const config = { ...createDefaultModelConfig(), gpuLayers: 2 };
    const before = estimateModelMemory(makeModel(), { ...config, contextSize: 256 });
    const after = estimateModelMemory(makeModel(), { ...config, contextSize: 257 });
    expect(after.gpuBytes).toBeGreaterThan(before.gpuBytes!);
    expect(after.modelAndKvBytes).toBeGreaterThan(before.modelAndKvBytes!);
  });

  it("updates GPU usage when offload changes without inflating Total memory", () => {
    const config = { ...createDefaultModelConfig(), contextSize: 512 };
    const cpuOnly = estimateModelMemory(makeModel(), { ...config, gpuLayers: 0 });
    const partiallyOffloaded = estimateModelMemory(makeModel(), { ...config, gpuLayers: 2 });
    expect(partiallyOffloaded.gpuBytes).toBeGreaterThan(cpuOnly.gpuBytes!);
    expect(partiallyOffloaded.modelAndKvBytes).toBe(cpuOnly.modelAndKvBytes);
  });

  it("accounts for the distinct output tensors if full extra-layer offload is requested", () => {
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      gpuLayers: 4,
      contextSize: 256,
    });
    expect(estimate.gpuWeightsBytes).toBe(390);
    expect(estimate.cpuWeightsBytes).toBe(150);
  });

  it("handles distinct key and value quantization types from custom arguments", () => {
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      gpuLayers: 1,
      contextSize: 256,
      extraArgs: ["--cache-type-k", "q8_0", "--cache-type-v=q4_0"],
    });
    expect(estimate.gpuKvBytes).toBe(0);
    expect(estimate.cpuKvBytes).toBe(3 * 256 * (2 * 34 + 2 * 18));
  });

  it("counts draft weights separately and flags excluded draft KV memory", () => {
    const draft = makeModel({
      path: "draft.gguf",
      memoryProfile: {
        layerBytes: [20, 30, 40],
        sharedBytes: 50,
        outputBytes: 10,
        storedBytes: 150,
        hasOutputTensor: true,
      },
    });
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      gpuLayers: 1,
      contextSize: 256,
      speculativeMode: "draft",
      draftGpuLayers: 2,
    }, draft);
    expect(estimate.gpuWeightsBytes).toBe(60 + 50);
    expect(estimate.notes).toContain("Draft-model KV cache is excluded.");
  });

  it("never presents missing tensor or KV metadata as zero memory", () => {
    const model = makeModel({ memoryProfile: null, architecture: "qwen3next" });
    const estimate = estimateModelMemory(model, createDefaultModelConfig());
    expect(estimate.cpuWeightsBytes).toBeNull();
    expect(estimate.gpuKvBytes).toBeNull();
    expect(estimate.modelAndKvBytes).toBeNull();
    expect(formatMemoryBytes(null)).toBe("N/A");
  });

  it("does not guess offloaded output weights for a tied or unclassified output", () => {
    const model = makeModel({
      memoryProfile: {
        layerBytes: [100, 110, 120],
        sharedBytes: 210,
        outputBytes: 0,
        storedBytes: 540,
        hasOutputTensor: false,
      },
    });
    const gpu = estimateModelMemory(model, { ...createDefaultModelConfig(), gpuLayers: 1 });
    expect(gpu.gpuWeightsBytes).toBeNull();
    const cpu = estimateModelMemory(model, { ...createDefaultModelConfig(), gpuLayers: 0 });
    expect(cpu.cpuWeightsBytes).toBe(540);
  });

  it("estimates Qwen3.5 tied output, hybrid cache and an inactive MTP block", () => {
    const state = (2048 * 128 + (2048 + 2 * 16 * 128) * 3) * 4;
    const model = makeModel({
      architecture: "qwen35",
      gpuLayerCount: 25,
      sizeBytes: 4100,
      memoryProfile: {
        layerBytes: Array(25).fill(100),
        activeLayerCount: 24,
        cacheLayers: Array.from({ length: 24 }, (_, index) =>
          (index + 1) % 4 === 0
            ? { kvHeads: 2, recurrentBytes: 0 }
            : { kvHeads: 0, recurrentBytes: state },
        ),
        sharedBytes: 1500,
        outputBytes: 100,
        tokenEmbeddingBytes: 1000,
        storedBytes: 4100,
        hasOutputTensor: false,
      },
      attentionKeyLength: 256,
      attentionValueLength: 256,
    });
    const estimate = estimateModelMemory(model, {
      ...createDefaultModelConfig(), gpuLayers: 4, contextSize: 512,
    });
    expect(estimate.gpuWeightsBytes).toBe(1300); // tied output + blocks 22 and 23
    expect(estimate.cpuWeightsBytes).toBe(3700); // excludes the inactive MTP block
    expect(estimate.gpuKvBytes).toBe(512 * 2 * 256 * 2 * 2 + state);
    expect(estimate.cpuKvBytes).toBe(5 * 512 * 2 * 256 * 2 * 2 + 17 * state);
    expect(estimate.modelAndKvBytes).toBe(5000 + 6 * 512 * 2 * 256 * 2 * 2 + 18 * state);
  });

  function gemmaModel(): CatalogModel {
    return makeModel({
      architecture: "gemma4", gpuLayerCount: 4, sizeBytes: 610,
      attentionHeadCountKv: null, attentionKeyLength: 512, attentionValueLength: 512,
      memoryProfile: {
        layerBytes: [100, 100, 100, 100], sharedBytes: 150, outputBytes: 60,
        storedBytes: 610, hasOutputTensor: true,
        cacheLayers: [
          { kvHeads: 8, recurrentBytes: 0, keyLength: 256, valueLength: 256, slidingWindow: 1024 },
          { kvHeads: 1, recurrentBytes: 0, keyLength: 512, valueLength: 512 },
          { kvHeads: 0, recurrentBytes: 0, keyLength: 256, valueLength: 256, slidingWindow: 1024 },
          { kvHeads: 0, recurrentBytes: 0, keyLength: 512, valueLength: 512 },
        ],
      },
    });
  }

  it("estimates Gemma sliding/full caches and counts shared KV once", () => {
    const config = { ...createDefaultModelConfig(), contextSize: 4096, gpuLayers: 0, parallelSlots: 1 };
    const estimate = estimateModelMemory(gemmaModel(), config);
    const sliding = 1536 * 8 * 256 * 2 * 2;
    const full = 4096 * 1 * 512 * 2 * 2;
    expect(estimate.cpuKvBytes).toBe(sliding + full);
    expect(estimate.modelAndKvBytes).toBe(610 + sliding + full);
    expect(estimateModelMemory(gemmaModel(), { ...config, contextSize: 8192 }).cpuKvBytes).toBe(sliding + full * 2);
    expect(estimateModelMemory(gemmaModel(), { ...config, microBatchSize: 1024 }).cpuKvBytes).toBe(2048 * 8 * 256 * 2 * 2 + full);
  });

  it("handles Gemma automatic unified slots, full SWA, and CPU KV offload", () => {
    const config = { ...createDefaultModelConfig(), contextSize: 8192, gpuLayers: 99 };
    const auto = estimateModelMemory(gemmaModel(), config);
    expect(auto.gpuKvBytes).toBe(4608 * 8 * 256 * 2 * 2 + 8192 * 512 * 2 * 2);
    expect(estimateModelMemory(gemmaModel(), { ...config, kvCacheOffload: false }).cpuKvBytes).toBe(auto.gpuKvBytes);
    const full = estimateModelMemory(gemmaModel(), { ...config, extraArgs: ["--swa-full"] });
    expect(full.gpuKvBytes).toBe(8192 * (8 * 256 + 512) * 2 * 2);
    const quantized = estimateModelMemory(gemmaModel(), { ...config, parallelSlots: 1, extraArgs: ["-ctk", "q8_0", "-ctv", "q8_0"] });
    expect(quantized.gpuKvBytes).toBe((1536 * 8 * 256 + 8192 * 512) / 32 * 34 * 2);
  });

  it("uses explicit slot and microbatch overrides in Gemma SWA allocation", () => {
    const base = { ...createDefaultModelConfig(), contextSize: 4096, gpuLayers: 0 };
    const expected = 1536 * 8 * 256 * 4 + 4096 * 512 * 4;
    expect(estimateModelMemory(gemmaModel(), { ...base, extraArgs: ["-np", "1"] }).cpuKvBytes).toBe(expected);
    expect(estimateModelMemory(gemmaModel(), { ...base, extraArgs: ["-np", "1", "-ub", "1024", "-b", "256"] }).cpuKvBytes)
      .toBe(1280 * 8 * 256 * 4 + 4096 * 512 * 4);
  });

  it("includes MTP companion weights with a Gemma target", () => {
    const config = { ...createDefaultModelConfig(), contextSize: 4096, gpuLayers: 0,
      speculativeMode: "mtp" as const, draftModelPath: "assistant.gguf", draftGpuLayers: 0 };
    const without = estimateModelMemory(gemmaModel(), { ...config, speculativeMode: "none" });
    const withDraft = estimateModelMemory(gemmaModel(), config, makeModel({ category: "Drafter" }));
    expect(withDraft.cpuWeightsBytes).toBe(610 + 540);
    expect(withDraft.modelAndKvBytes).toBe((without.modelAndKvBytes ?? 0) + 540);
    expect(estimateModelMemory(gemmaModel(), config).modelAndKvBytes).toBeNull();
  });

  it("estimates LFM2 attention layers and recurrent convolution buffers", () => {
    const recurrent = 2048 * (3 - 1) * 4;
    const model = makeModel({
      architecture: "lfm2",
      gpuLayerCount: 3,
      attentionHeadCount: 32,
      attentionHeadCountKv: null,
      embeddingLength: 2048,
      attentionKeyLength: null,
      attentionValueLength: null,
      memoryProfile: {
        layerBytes: [100, 110, 120],
        sharedBytes: 150,
        outputBytes: 60,
        storedBytes: 540,
        hasOutputTensor: true,
        cacheLayers: [
          { kvHeads: 0, recurrentBytes: recurrent },
          { kvHeads: 8, recurrentBytes: 0 },
          { kvHeads: 0, recurrentBytes: recurrent },
        ],
      },
    });
    const estimate = estimateModelMemory(model, {
      ...createDefaultModelConfig(), gpuLayers: 2, contextSize: 256,
    });
    expect(estimate.gpuKvBytes).toBe(recurrent);
    expect(estimate.cpuKvBytes).toBe(recurrent + 256 * 8 * 64 * 2 * 2);
    expect(estimate.modelAndKvBytes).not.toBeNull();
  });

  it("does not invent recurrent memory for an unknown hybrid architecture", () => {
    const model = makeModel({ architecture: "qwen35", memoryProfile: null });
    expect(estimateModelMemory(model, createDefaultModelConfig()).modelAndKvBytes).toBeNull();
  });

  it("does not assume model max context when settings are automatic", () => {
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      contextSize: null,
    });
    expect(estimate.cpuKvBytes).toBeNull();
  });

  it("flags unsupported cache types rather than inventing a number", () => {
    const estimate = estimateModelMemory(makeModel(), {
      ...createDefaultModelConfig(),
      extraArgs: ["--cache-type-k", "unknown_type"],
    });
    expect(estimate.gpuKvBytes).toBeNull();
  });

  it("shows a readable unit for known bytes", () => {
    expect(formatMemoryBytes(GiB)).toBe("1.00 GiB");
  });
});

describe("runtime planner presentation", () => {
  const model = makeModel();
  const config = { ...createDefaultModelConfig(), gpuLayers: 2, contextSize: 256 };
  const runtime = { runtimeId: "llama-cuda", effectiveGpuLayers: 2, effectiveFlashAttention: true, detail: "Fixture" };
  it("does not add metadata to an actual plan", () => {
    const actual = presentRuntimeModelMemory(model, config, {
      ...runtime, status: "estimated", gpuBytes: 341, totalBytes: 842,
    });
    expect(actual).toMatchObject({ gpuBytes: 341, totalBytes: 842, label: "Planned", totalLabel: "Total" });
  });
  it("adds only supported metadata KV to partial weights", () => {
    const kv = estimateModelMemory(model, config);
    const partial = presentRuntimeModelMemory(model, config, {
      ...runtime, status: "partial", gpuBytes: 341, totalBytes: 842,
    });
    expect(partial).toMatchObject({
      gpuBytes: 341 + kv.gpuKvBytes!, totalBytes: 842 + kv.gpuKvBytes! + kv.cpuKvBytes!,
      label: "Weights + KV", totalLabel: "Combined",
    });
  });
  it("honors actual CPU fallback and reports metadata rather than measured totals", () => {
    const sample = presentRuntimeModelMemory(model, config, {
      ...runtime, status: "metadata", effectiveGpuLayers: 0, effectiveFlashAttention: false,
      gpuBytes: null, totalBytes: null,
    });
    expect(sample).toMatchObject({ gpuBytes: 0, label: "Approximate", totalLabel: "Combined" });
    expect(sample.totalBytes).toBeGreaterThan(0);
  });
  it("includes the validated ordinary draft companion while labelling the result partial", () => {
    const draft = makeModel();
    const settings = { ...config, speculativeMode: "draft" as const, draftModelPath: draft.path, draftGpuLayers: 0 };
    const sample = presentRuntimeModelMemory(model, settings, {
      ...runtime, status: "metadata", gpuBytes: null, totalBytes: null, detail: "Draft KV excluded.",
    }, draft);
    const expected = estimateModelMemory(model, settings, draft);
    expect(sample).toMatchObject({
      gpuBytes: expected.gpuBytes,
      totalBytes: expected.modelAndKvBytes,
      label: "Approximate", totalLabel: "Combined",
    });
    expect(sample.detail).toContain("Draft KV excluded");
    expect(presentRuntimeModelMemory(model, settings, {
      ...runtime, status: "metadata", gpuBytes: null, totalBytes: null,
    }).totalBytes).toBeNull();
  });
  it("falls back to qualified metadata and does not invent missing allocations", () => {
    const partial = presentRuntimeModelMemory(makeModel({ architecture: "unknown" }), config, {
      ...runtime, status: "partial", gpuBytes: 341, totalBytes: 842,
    });
    expect(partial).toMatchObject({ gpuBytes: 341, totalBytes: 842, label: "Weights only" });
    const unavailable = presentRuntimeModelMemory(model, config, {
      ...runtime, runtimeId: "prism-cuda", status: "unavailable", gpuBytes: null, totalBytes: null,
    });
    expect(unavailable).toMatchObject({ label: "Approximate", totalLabel: "Combined" });
    expect(unavailable.gpuBytes).toBeGreaterThan(0);
    expect(presentRuntimeModelMemory(makeModel({ memoryProfile: null }), config, null).gpuBytes).toBeNull();
    const pending = presentRuntimeModelMemory(model, config, null);
    expect(pending).toMatchObject({ label: "Approximate", totalLabel: "Combined" });
    expect(pending.gpuBytes).toBeGreaterThan(0);
    const mtp = presentRuntimeModelMemory(model, { ...config, speculativeMode: "mtp" }, { ...runtime, status: "unavailable", gpuBytes: null, totalBytes: null });
    expect(mtp.gpuBytes).toBeGreaterThan(0);
    expect(mtp.detail).toContain("Additional MTP");
  });
});
