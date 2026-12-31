import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LoadModelSettingsPage } from "./LoadModelSettingsPage";
import { createDefaultModelConfig, createDefaultServerSettings } from "../../lib/config";
import type { CatalogModel } from "../models/types";
import { ServerDashboard } from "./ServerDashboard";
import { ServerSettingsDialog } from "./ServerSettingsDialog";
import type { ServerStatus } from "../../lib/tauri";

const model: CatalogModel = {
  id: "test", name: "Test model", path: "test.gguf", publisher: "Local",
  category: "LLM", architecture: "qwen3", parameters: "7B", contextLength: "8k",
  contextTokens: 8192, sizeBytes: 540, gpuLayerCount: 3, embeddingLength: 128,
  attentionHeadCount: 4, attentionHeadCountKv: 2, attentionKeyLength: 32,
  attentionValueLength: 32,
  memoryProfile: {
    layerBytes: [100, 110, 120], sharedBytes: 150, outputBytes: 60,
    storedBytes: 540, hasOutputTensor: true,
  },
  poolingType: null, quantization: "Q4_K_M", size: "540 B", modified: "Today",
  chatTemplate: null, tokenizerFingerprint: null, supportsMtp: false,
  supportsReasoning: false, supportsThinkingToggle: false,
  supportsReasoningEffort: false, supportsReasoningPreserve: false,
  supportsVision: false, supportsTools: false,
};

describe("Server UI", () => {
  it("preserves context and GPU bounds, Auto settings and native form semantics", () => {
    const config = { ...createDefaultModelConfig(), cpuThreads: null };
    const page = renderToStaticMarkup(createElement(LoadModelSettingsPage, {
      model, availableModels: [model], config,
      onChange: vi.fn(), onCancel: vi.fn(), onLoad: vi.fn(),
    }));
    expect(page).toContain('aria-label="Context Length slider"');
    expect(page).toContain('aria-label="GPU Offload slider"');
    expect(page.match(/<input[^>]+aria-label="GPU Offload slider"[^>]+>/)?.[0]).toContain('max="3"');
    expect(page.match(/<input[^>]+aria-label="Context Length slider"[^>]+>/)?.[0]).toContain('max="8192"');
    expect(page.match(/<input[^>]+aria-label="Override CPU Thread Pool Size"[^>]+>/)?.[0]).not.toContain('checked=""');
    expect(page).toContain(">Auto<");
    expect(page).toContain("Estimated Memory Usage");
  });

  it("keeps an empty dashboard and collapsed disclosure actionable", () => {
    const html = renderToStaticMarkup(createElement(ServerDashboard, {
      servers: [], pendingModelPaths: [], logs: [], selectedPort: null,
      allModels: [model], modelsReady: true, configs: {},
      serverSettings: createDefaultServerSettings(), gatewayRunning: false,
      onSelectServer: vi.fn(), onStop: vi.fn(), onLoadModel: vi.fn(),
      onServerSettingsChange: vi.fn(),
    }));
    expect(html).toContain("No models are currently loaded.");
    expect(html).toContain("Use Load Model to start a local GGUF.");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Supported Endpoints");
    expect(html).not.toContain("/v1/models");
  });

  it("preserves the live worker's state and stop control", () => {
    const worker: ServerStatus = {
      backend: "llama.cpp", runtimeId: "cpu", runtimeFallback: null,
      modelPath: model.path, modelId: "test-worker", modelName: "test",
      modelCategory: "LLM", quantization: "Q4_K_M",
      supportsMtp: false, supportsVision: false, supportsTools: false,
      port: 4501, pid: 100, memoryBytes: 1024, vramBytes: 0,
      sharedGpuBytes: 2048, running: true, state: "loading",
    };
    const html = renderToStaticMarkup(createElement(ServerDashboard, {
      servers: [worker], pendingModelPaths: [model.path], logs: [], selectedPort: worker.port,
      allModels: [model], modelsReady: true, configs: {},
      serverSettings: createDefaultServerSettings(), gatewayRunning: true,
      onSelectServer: vi.fn(), onStop: vi.fn(), onLoadModel: vi.fn(),
      onServerSettingsChange: vi.fn(),
    }));
    expect(html).toContain("API running");
    expect(html).toContain("running-model-card is-selected");
    expect(html.match(/role="article"/g)).toHaveLength(1);
    expect(html).toContain(">Loading<");
    expect(html).toContain("1.0 KB");
    expect(html).toContain('aria-label="RAM: 1.0 KB"');
    expect(html).toContain('aria-label="VRAM: 0 B; shared GPU memory: 2.0 KB"');
    expect(html.match(/<button[^>]+running-model-card__stop[^>]*>/)?.[0]).not.toContain("disabled");
    const unknown = renderToStaticMarkup(createElement(ServerDashboard, {
      servers: [{ ...worker, memoryBytes: null, vramBytes: null, sharedGpuBytes: null }],
      pendingModelPaths: [], logs: [], selectedPort: worker.port,
      allModels: [model], modelsReady: true, configs: {},
      serverSettings: createDefaultServerSettings(), gatewayRunning: true,
      onSelectServer: vi.fn(), onStop: vi.fn(), onLoadModel: vi.fn(),
      onServerSettingsChange: vi.fn(),
    }));
    expect(unknown).toContain('aria-label="RAM: N/A"');
    expect(unknown).toContain('aria-label="VRAM: N/A; shared GPU memory: N/A"');
  });

  it("retains server port limits and disabled JIT options", () => {
    const settings = { ...createDefaultServerSettings(), jitModelLoading: false, port: 9000 };
    const html = renderToStaticMarkup(createElement(ServerSettingsDialog, {
      open: true, settings, onClose: vi.fn(), onChange: vi.fn(),
    }));
    const port = html.match(/<input[^>]+aria-label="Server port"[^>]*>/)?.[0];
    const ttl = html.match(/<input[^>]+aria-label="Maximum idle TTL in minutes"[^>]*>/)?.[0];
    expect(port).toContain('min="1"');
    expect(port).toContain('max="65535"');
    expect(port).toContain('value="9000"');
    expect(ttl).toContain('max="525600"');
    expect(ttl).toContain('disabled=""');
  });
});
