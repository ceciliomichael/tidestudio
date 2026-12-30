import { Activity, Bot, Download, Info } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/ui/components/empty-state/EmptyState";
import { SegmentedField } from "../../components/ui/SegmentedField";
import type { ModelConfig } from "../../lib/config";
import { ModelInfoTab } from "./ModelInfoTab";
import { ModelInferenceTab } from "./ModelInferenceTab";
import { ModelLoadTab } from "./ModelLoadTab";
import type { CatalogModel } from "./types";

type Props = {
  selectedModel: CatalogModel | null;
  availableModels: CatalogModel[];
  config: ModelConfig | null;
  runtimeLoaded?: boolean;
  onChange: (config: ModelConfig) => void;
};

export function ModelInspector({ selectedModel, config, ...props }: Props) {
  if (!selectedModel || !config) {
    return (
      <section className="model-inspector">
        <EmptyState
          className="studio-models-empty"
          size="compact"
          icon={<Bot size={20} />}
          title="No model selected"
          description="Select a model to inspect and configure it."
        />
      </section>
    );
  }

  return <SelectedModelInspector key={selectedModel.id} model={selectedModel} config={config} {...props} />;
}

function SelectedModelInspector({
  model, config, runtimeLoaded = false, availableModels, onChange,
}: Omit<Props, "selectedModel" | "config"> & { model: CatalogModel; config: ModelConfig }) {
  const [tab, setTab] = useState<"info" | "load" | "inference">("info");
  const shared = { model, config, runtimeLoaded, onChange };

  return (
    <section className="model-inspector studio-model-inspector" aria-label="Selected model">
      <header className="model-inspector__header">
        <div className="model-inspector__title">
          <Bot size={16} strokeWidth={1.9} aria-hidden="true" />
          <strong title={model.name}>{model.name}</strong>
        </div>
      </header>
      <SegmentedField
        className="studio-model-inspector__segments"
        ariaLabel="Model inspector"
        value={tab}
        onChange={setTab}
        options={[
          { value: "info", label: "Info", icon: Info },
          { value: "load", label: "Load", icon: Download },
          { value: "inference", label: "Inference", icon: Activity },
        ]}
      />
      <div className="studio-model-inspector__panel" key={tab} role="region" aria-label={tab === "info" ? "Info" : tab === "load" ? "Load" : "Inference"}>
        {tab === "info" && <ModelInfoTab model={model} />}
        {tab === "load" && <ModelLoadTab {...shared} availableModels={availableModels} />}
        {tab === "inference" && <ModelInferenceTab {...shared} />}
      </div>
    </section>
  );
}
