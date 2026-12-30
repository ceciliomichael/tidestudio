import { Activity, Bot, Download, Info } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/ui/components/empty-state/EmptyState";
import { Tabs } from "../../components/ui/components/tabs/Tabs";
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
  const [tab, setTab] = useState("info");
  const shared = { model, config, runtimeLoaded, onChange };

  return (
    <section className="model-inspector studio-model-inspector" aria-label="Selected model">
      <header className="model-inspector__header">
        <div className="model-inspector__title">
          <Bot size={16} strokeWidth={1.9} aria-hidden="true" />
          <strong title={model.name}>{model.name}</strong>
        </div>
      </header>
      <Tabs
        className="studio-model-inspector__tabs"
        label="Model inspector"
        variant="ghost"
        indicator="none"
        fullWidth
        size="sm"
        value={tab}
        onValueChange={setTab}
        items={[
          { value: "info", label: "Info", icon: <Info size={15} />, content: tab === "info" && <ModelInfoTab model={model} /> },
          { value: "load", label: "Load", icon: <Download size={15} />, content: tab === "load" && <ModelLoadTab {...shared} availableModels={availableModels} /> },
          { value: "inference", label: "Inference", icon: <Activity size={15} />, content: tab === "inference" && <ModelInferenceTab {...shared} /> },
        ]}
      />
    </section>
  );
}
