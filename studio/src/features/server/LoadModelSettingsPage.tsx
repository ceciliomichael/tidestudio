import { useEffect, useState } from "react";
import { Card } from "../../components/ui/components/card/Card";
import { Badge } from "../../components/ui/components/badge/Badge";
import { Input } from "../../components/ui/components/input/Input";
import { Checkbox } from "../../components/ui/components/checkbox/Checkbox";
import { Slider } from "../../components/ui/components/slider/Slider";
import { Button } from "../../components/ui/Button";
import { Dropdown, type DropdownOption } from "../../components/ui/Dropdown";
import { InputField } from "../../components/ui/InputField";
import { Switch } from "../../components/ui/Switch";
import type {
  EmbeddingPooling,
  ModelConfig,
  SpeculativeMode,
} from "../../lib/config";
import {
  presentRuntimeModelMemory,
  formatMemoryBytes,
  gpuLayerMaximum,
  normalizedGpuLayers,
} from "../models/modelMemory";
import { useRuntimeMemoryEstimate } from "./useRuntimeMemoryEstimate";
import { buildServerConfig } from "./serverLaunchConfig";
import { compatibleDraftModels, mtpCompanionModels, type CatalogModel } from "../models/types";

type Props = {
  model: CatalogModel;
  availableModels: CatalogModel[];
  config: ModelConfig;
  onChange: (config: ModelConfig) => void;
  onCancel: () => void;
  onLoad: () => void;
};

type NumericKey =
  | "contextSize"
  | "gpuLayers"
  | "cpuThreads"
  | "batchSize"
  | "microBatchSize"
  | "parallelSlots"
  | "ropeFrequencyBase"
  | "ropeFrequencyScale";

const POOLING_OPTIONS: DropdownOption<EmbeddingPooling>[] = [
  { label: "Model default", value: "model" },
  { label: "Mean", value: "mean" },
  { label: "CLS", value: "cls" },
  { label: "Last token", value: "last" },
];

function NumberValueInput({
  value,
  min,
  max,
  step = 1,
  placeholder,
  onChange,
}: {
  value: number | null;
  min?: number;
  max?: number;
  step?: number | "any";
  placeholder?: string;
  onChange: (value: number) => void;
}) {
  const [draftValue, setDraftValue] = useState(value === null ? "" : String(value));

  useEffect(() => {
    setDraftValue(value === null ? "" : String(value));
  }, [value]);

  return (
    <Input
      size="sm"
      className="load-model-settings__number"
      type="number"
      min={min}
      max={max}
      step={step}
      value={draftValue}
      placeholder={placeholder}
      onChange={(event) => {
        const raw = event.target.value;
        setDraftValue(raw);
        if (!raw) return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          onChange(parsed);
        }
      }}
      onBlur={() => {
        if (!draftValue && value !== null) {
          setDraftValue(String(value));
        }
      }}
    />
  );
}

function NumericRow({
  label,
  value,
  autoValue,
  min,
  max,
  step = 1,
  hint,
  onChange,
}: {
  label: string;
  value: number | null;
  autoValue: number;
  min: number;
  max?: number;
  step?: number | "any";
  hint?: string;
  onChange: (value: number | null) => void;
}) {
  return (
    <div className="load-model-settings__field">
      <div className="load-model-settings__field-main">
        <div className="server-optional-number">
          <Checkbox
            label={label}
            checked={value !== null}
            aria-label={`Override ${label}`}
            onCheckedChange={(checked) => onChange(checked ? autoValue : null)}
          />
        </div>
        {value === null ? (
          <span className="load-model-settings__auto">Auto</span>
        ) : (
          <NumberValueInput
            value={value}
            min={min}
            max={max}
            step={step}
            onChange={onChange}
          />
        )}
      </div>
      {hint ? <p className="load-model-settings__hint">{hint}</p> : null}
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="load-model-settings__field-main">
      <span>{label}</span>
      <Switch
        className="tide-switch"
        label={label}
        checked={checked}
        onChange={onChange}
      />
    </div>
  );
}

export function LoadModelSettingsPage({
  model,
  availableModels,
  config,
  onChange,
  onCancel,
  onLoad,
}: Props) {
  const isLlm = model.category === "LLM";
  const isReranker =
    model.category === "Embedding" && model.poolingType === "rank";
  const isEmbedding = model.category === "Embedding" && !isReranker;
  const isDecision = model.category === "DECISION";
  const isDrafter = model.category === "Drafter";
  const contextMax = Math.max(4096, model.contextTokens ?? 0, config.contextSize ?? 0);
  const gpuMax = gpuLayerMaximum(model);
  const displayedGpuLayers = normalizedGpuLayers(model, config.gpuLayers);

  const speculativeOptions: DropdownOption<SpeculativeMode>[] = [
    { label: "Disabled", value: "none" },
    { label: "MTP", value: "mtp" },
    { label: "Draft model", value: "draft" },
  ];
  const speculativeMode = config.speculativeMode;
  const showModelSelector = speculativeMode !== "none";
  const draftCandidates = speculativeMode === "mtp"
    ? mtpCompanionModels(model, availableModels)
    : compatibleDraftModels(model, availableModels);
  const selectedDraftIsAvailable = draftCandidates.some(
    (candidate) => candidate.path === config.draftModelPath,
  );
  const draftModelOptions: DropdownOption<string>[] = [
    ...(speculativeMode === "mtp"
      ? [{ label: "Use model's built-in MTP", value: "" }]
      : [{ label: "Select compatible model", value: "" }]),
    ...(!selectedDraftIsAvailable && config.draftModelPath
      ? [{ label: "Selected model is unavailable", value: config.draftModelPath }]
      : []),
    ...draftCandidates.map((candidate) => ({
      label: candidate.name,
      value: candidate.path,
      badge: candidate.category === "Drafter" ? "Drafter" : candidate.quantization,
    })),
  ];
  function update(patch: Partial<ModelConfig>) {
    onChange({ ...config, ...patch });
  }

  function updateNumeric(key: NumericKey, value: number | null) {
    update({ [key]: value });
  }

  function changeSpeculativeMode(nextMode: SpeculativeMode) {
    update({
      speculativeMode: nextMode,
      draftModelPath: "",
    });
  }

  const invalid =
    ([
      ["contextSize", 1],
      ["gpuLayers", 0],
      ["cpuThreads", 1],
      ["batchSize", 1],
      ["microBatchSize", 1],
      ["parallelSlots", 1],
      ["ropeFrequencyBase", 0.000001],
      ["ropeFrequencyScale", 0.000001],
    ] as const).some(([key, min]) => {
      const value = config[key];
      return (
        value !== null &&
        (!Number.isFinite(value) ||
          value < min ||
          (key !== "ropeFrequencyBase" &&
            key !== "ropeFrequencyScale" &&
            !Number.isInteger(value)))
      );
    }) ||
    (config.batchSize !== null &&
      config.microBatchSize !== null &&
      config.microBatchSize > config.batchSize) ||
    (isLlm && speculativeMode !== "none" && (
      (config.draftMaxTokens !== null &&
        (!Number.isInteger(config.draftMaxTokens) || config.draftMaxTokens < 1)) ||
      (config.draftMinTokens !== null &&
        (!Number.isInteger(config.draftMinTokens) || config.draftMinTokens < 0)) ||
      (config.draftMinProbability !== null &&
        (!Number.isFinite(config.draftMinProbability) ||
          config.draftMinProbability < 0 || config.draftMinProbability > 1)) ||
      (config.draftMaxTokens !== null &&
        config.draftMinTokens !== null &&
        config.draftMinTokens > config.draftMaxTokens)
    )) ||
    (isLlm &&
      (speculativeMode === "draft" || (speculativeMode === "mtp" && Boolean(config.draftModelPath))) &&
      !selectedDraftIsAvailable);

  const memoryEstimate = useRuntimeMemoryEstimate(
    buildServerConfig(model, config),
    !invalid && !isReranker,
  );
  const memory = presentRuntimeModelMemory(
    model, config, memoryEstimate,
    draftCandidates.find((candidate) => candidate.path === config.draftModelPath),
    !invalid && !isReranker,
  );
  const memoryValue = (bytes: number | null) => bytes == null && !memoryEstimate && memory.label === "Estimating" ? "\u2014" : formatMemoryBytes(bytes);

  return (
    <>
      <div
        className="load-model-settings__body"
        onKeyDown={(event) => {
          if (event.ctrlKey && event.key === "Enter" && !invalid && !isReranker) {
            event.preventDefault();
            onLoad();
          }
        }}
      >
        <Card variant="outline" className="load-model-settings__memory-card">
          <div className="load-model-settings__memory-title">
            <strong>Estimated Memory Usage</strong>
            <Badge title={memory.detail}>{memory.label}</Badge>
          </div>
          <div className="load-model-settings__memory-values" title={memory.detail} aria-label={memory.detail}>
            <span>
              GPU <strong>{memoryValue(memory.gpuBytes)}</strong>
            </span>
            <span>
              {memory.totalLabel} <strong>{memoryValue(memory.totalBytes)}</strong>
            </span>
          </div>
        </Card>

        <section className="load-model-settings__section">
          <div className="load-model-settings__field">
            <label className="load-model-settings__field-main">
              <span>Context Length</span>
              <NumberValueInput
                min={1}
                max={contextMax}
                value={config.contextSize}
                placeholder="Auto"
                onChange={(value) => updateNumeric("contextSize", value)}
              />
            </label>
            {model.contextTokens ? (
              <p className="load-model-settings__context-support">
                <span>Model supports up to</span>
                <strong>{model.contextTokens.toLocaleString()}</strong>
                <span>tokens</span>
              </p>
            ) : null}
            <div className="server-load-slider">
              <Slider
                label="Context Length"
                aria-label="Context Length slider"
                min={1}
                max={contextMax}
                step={1}
                value={config.contextSize ?? 4096}
                onValueChange={(value) => updateNumeric("contextSize", value)}
              />
            </div>
          </div>

          <div className="load-model-settings__field">
            <label className="load-model-settings__field-main">
              <span>GPU Offload</span>
              <NumberValueInput
                min={0}
                max={gpuMax}
                value={displayedGpuLayers}
                placeholder="Auto"
                onChange={(value) =>
                  updateNumeric("gpuLayers", normalizedGpuLayers(model, value))
                }
              />
            </label>
            <div className="server-load-slider">
              <Slider
                label="GPU Offload"
                aria-label="GPU Offload slider"
                min={0}
                max={gpuMax}
                step={1}
                value={Math.max(0, displayedGpuLayers ?? 0)}
                onValueChange={(value) => updateNumeric("gpuLayers", value)}
              />
            </div>
          </div>

          <NumericRow
            label="CPU Thread Pool Size"
            min={1}
            value={config.cpuThreads}
            autoValue={Math.max(1, navigator.hardwareConcurrency || 1)}
            onChange={(value) => updateNumeric("cpuThreads", value)}
          />
          <NumericRow
            label="Evaluation Batch Size"
            min={1}
            value={config.batchSize}
            autoValue={2048}
            onChange={(value) => updateNumeric("batchSize", value)}
          />
          <NumericRow
            label="Physical Batch Size"
            min={1}
            value={config.microBatchSize}
            autoValue={512}
            hint="Physical batch size cannot exceed evaluation batch size when both are set."
            onChange={(value) => updateNumeric("microBatchSize", value)}
          />
          {!isDecision ? (
            <NumericRow
              label="Max Concurrent Predictions"
              min={1}
              value={config.parallelSlots}
              autoValue={4}
              onChange={(value) => updateNumeric("parallelSlots", value)}
            />
          ) : null}
          {isLlm ? (
            <>
              <ToggleRow
                label="Offload KV Cache to GPU Memory"
                checked={config.kvCacheOffload}
                onChange={(kvCacheOffload) => update({ kvCacheOffload })}
              />
              <NumericRow
                label="RoPE Frequency Base"
                min={0.000001}
                step="any"
                value={config.ropeFrequencyBase}
                autoValue={10000}
                onChange={(value) => updateNumeric("ropeFrequencyBase", value)}
              />
              <NumericRow
                label="RoPE Frequency Scale"
                min={0.000001}
                step="any"
                value={config.ropeFrequencyScale}
                autoValue={1}
                onChange={(value) => updateNumeric("ropeFrequencyScale", value)}
              />
            </>
          ) : null}
          <ToggleRow
            label="Flash Attention"
            checked={config.flashAttention}
            onChange={(flashAttention) => update({ flashAttention })}
          />
        </section>

        {isLlm ? (
          <section className="load-model-settings__section">
            <h3>Speculative Decoding</h3>
            <div className="load-model-settings__field-main load-model-settings__speculative-mode">
              <span>Mode</span>
              <Dropdown
                ariaLabel="Speculative decoding mode"
                value={speculativeMode}
                options={speculativeOptions}
                onChange={changeSpeculativeMode}
              />
            </div>
            {showModelSelector ? (
              speculativeMode === "mtp" || draftCandidates.length ? (
                <div className="load-model-settings__field-main load-model-settings__draft-model">
                  <span>{speculativeMode === "mtp" ? "MTP Model" : "Draft Model"}</span>
                  <Dropdown
                    ariaLabel={speculativeMode === "mtp" ? "MTP model" : "Compatible draft model"}
                    value={config.draftModelPath}
                    options={draftModelOptions}
                    onChange={(draftModelPath) => update({ draftModelPath })}
                  />
                </div>
              ) : (
                <p className="load-model-settings__hint load-model-settings__draft-empty">
                  No installed model has a matching tokenizer and vocabulary fingerprint.
                </p>
              )
            ) : null}
            {speculativeMode === "mtp" ? (
              <p className="load-model-settings__hint">
                llama.cpp validates MTP support and the selected companion when loading.
              </p>
            ) : null}
            {speculativeMode !== "none" ? (
              <>
                <InputField
                  label="Max Draft Tokens"
                  type="number"
                  min={1}
                  layout="inline"
                  compact
                  value={config.draftMaxTokens ?? ""}
                  onChange={(event) => update({
                    draftMaxTokens: event.target.value ? Number(event.target.value) : null,
                  })}
                />
                <InputField
                  label="Min Draft Tokens"
                  type="number"
                  min={0}
                  layout="inline"
                  compact
                  value={config.draftMinTokens ?? ""}
                  onChange={(event) => update({
                    draftMinTokens: event.target.value ? Number(event.target.value) : null,
                  })}
                />
                <InputField
                  label="Draft Min Probability"
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  layout="inline"
                  compact
                  value={config.draftMinProbability ?? ""}
                  onChange={(event) => update({
                    draftMinProbability: event.target.value ? Number(event.target.value) : null,
                  })}
                />
              </>
            ) : null}
            {speculativeMode === "draft" || (speculativeMode === "mtp" && config.draftModelPath) ? (
              <>
                <InputField
                  label="Draft GPU Layers"
                  type="number"
                  layout="inline"
                  compact
                  value={config.draftGpuLayers ?? ""}
                  onChange={(event) => update({
                    draftGpuLayers: event.target.value ? Number(event.target.value) : null,
                  })}
                />
              </>
            ) : null}
          </section>
        ) : null}

        {isEmbedding ? (
          <section className="load-model-settings__section">
            <h3>Embedding Output</h3>
            <div className="load-model-settings__field-main">
              <span>Pooling</span>
              <Dropdown
                ariaLabel="Embedding pooling"
                value={config.embeddingPooling}
                options={POOLING_OPTIONS}
                onChange={(embeddingPooling) => update({ embeddingPooling })}
              />
            </div>
          </section>
        ) : null}

        {isReranker || isDrafter ? (
          <p className="load-model-settings__notice">
            {isReranker
              ? "This rank-pooling model is a reranker. TideStudio does not currently expose a reranking endpoint."
              : "Drafter models are configured from the target LLM's speculative decoding settings."}
          </p>
        ) : null}

      </div>

      <footer className="load-model-settings__footer">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button
          variant="primary"
          disabled={invalid || isReranker}
          onClick={onLoad}
        >
          Load Model
        </Button>
      </footer>
    </>
  );
}
