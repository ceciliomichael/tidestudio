import type { ModelConfig } from "../../lib/config";
import type { ServerConfig } from "../../lib/tauri";
import type { CatalogModel } from "../models/types";

export function buildServerConfig(model: CatalogModel, modelConfig: ModelConfig): ServerConfig {
  return {
    modelPath: model.path,
    modelName: model.name,
    modelCategory: model.category,
    quantization: model.quantization,
    supportsReasoning: model.supportsReasoning,
    supportsThinkingToggle: model.supportsThinkingToggle,
    supportsReasoningEffort: model.supportsReasoningEffort,
    supportsReasoningPreserve: model.supportsReasoningPreserve,
    supportsMtp: model.supportsMtp,
    supportsVision: model.supportsVision,
    supportsTools: model.supportsTools,
    ...modelConfig,
    runtimeId: "auto",
    speculativeMode:
      model.category === "LLM" ? modelConfig.speculativeMode : "none",
    chatTemplate:
      model.category !== "LLM" ||
      !modelConfig.chatTemplate.trim() ||
      modelConfig.chatTemplate === model.chatTemplate
        ? ""
        : modelConfig.chatTemplate,
  };
}
