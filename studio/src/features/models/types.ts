import type { ModelMemoryProfile } from "../../lib/tauri";

export type ModelCategory = "LLM" | "Embedding" | "Drafter" | "DECISION";

export function modelFileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function modelDisplayName(path: string): string {
  return modelFileName(path).replace(/\.gguf$/i, "");
}

function normalizedModelPath(path: string): string {
  const normalized = path.replaceAll("\\", "/").toLowerCase();
  const withoutVerbatimPrefix = normalized.startsWith("//?/unc/")
    ? `//${normalized.slice(8)}`
    : normalized.startsWith("//?/")
      ? normalized.slice(4)
      : normalized;
  return withoutVerbatimPrefix.replace(/\/+$/, "");
}

export function sameModelPath(left: string, right: string): boolean {
  return normalizedModelPath(left) === normalizedModelPath(right);
}

export type CatalogModel = {
  memoryProfile: ModelMemoryProfile | null;
  id: string;
  name: string;
  path: string;
  publisher: string;
  category: ModelCategory;
  architecture: string;
  parameters: string;
  contextLength: string;
  contextTokens: number | null;
  sizeBytes: number;
  gpuLayerCount: number | null;
  embeddingLength: number | null;
  attentionHeadCount: number | null;
  attentionHeadCountKv: number | null;
  attentionKeyLength: number | null;
  attentionValueLength: number | null;
  poolingType: string | null;
  quantization: string;
  size: string;
  modified: string;
  chatTemplate: string | null;
  tokenizerFingerprint: string | null;
  supportsMtp: boolean;
  supportsReasoning: boolean;
  supportsThinkingToggle: boolean;
  supportsReasoningEffort: boolean;
  supportsReasoningPreserve: boolean;
  supportsVision: boolean;
  supportsTools: boolean;
};


export function runnableModels(models: CatalogModel[]): CatalogModel[] {
  return models.filter((model) => model.category !== "Drafter");
}

export function mtpCompanionModels(target: CatalogModel, models: CatalogModel[]): CatalogModel[] {
  if (target.category !== "LLM") {
    return [];
  }
  return models.filter((candidate) =>
    !sameModelPath(candidate.path, target.path)
    && candidate.category === "Drafter"
    && (candidate.supportsMtp || ["gemma4-assistant", "gemma4_assistant"].includes(candidate.architecture)),
  );
}

export function compatibleDraftModels(
  target: CatalogModel,
  models: CatalogModel[],
): CatalogModel[] {
  const fingerprint = target.tokenizerFingerprint;
  if (!fingerprint || target.category !== "LLM") {
    return [];
  }

  return models.filter((candidate) => {
    if (sameModelPath(candidate.path, target.path) || candidate.tokenizerFingerprint !== fingerprint) {
      return false;
    }
    return !["gemma4-assistant", "gemma4_assistant"].includes(candidate.architecture)
      && (candidate.category === "LLM" || candidate.category === "Drafter");
  });
}
