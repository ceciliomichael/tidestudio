import {
  Check,
  ChevronRight,
  Copy,
  Eye,
  Hammer,
  Plus,
  Settings2,
  Square,
} from "lucide-react";
import { useState } from "react";
import { Card } from "../../components/ui/components/card/Card";
import { EmptyState } from "../../components/ui/components/empty-state/EmptyState";
import { Badge } from "../../components/ui/components/badge/Badge";
import { Tooltip } from "../../components/ui/components/tooltip/Tooltip";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import type {
  ModelConfig,
  ServerSettings,
} from "../../lib/config";
import type { ServerStatus } from "../../lib/tauri";
import { modelDisplayName, type CatalogModel } from "../models/types";
import { LoadModelDialog } from "./LoadModelDialog";
import { ServerLogsPanel } from "./ServerLogsPanel";
import { ServerSettingsDialog } from "./ServerSettingsDialog";
import { SupportedEndpointsPanel } from "./SupportedEndpointsPanel";
import { useResizableLogsPanel } from "./useResizableLogsPanel";

type Props = {
  servers: ServerStatus[];
  pendingModelPaths: string[];
  logs: string[];
  selectedPort: number | null;
  allModels: CatalogModel[];
  modelsReady: boolean;
  configs: Record<string, ModelConfig>;
  serverSettings: ServerSettings;
  gatewayRunning: boolean;
  onSelectServer: (port: number) => void;
  onStop: (port: number) => Promise<void>;
  onLoadModel: (model: CatalogModel, config: ModelConfig) => Promise<void>;
  onServerSettingsChange: (settings: ServerSettings) => void;
};

function formatMemory(bytes: number | null) {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) {
    return "N/A";
  }
  if (bytes === 0) return "0 B";

  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value.toFixed(unit >= 3 ? 2 : 1)} ${units[unit]}`;
}

function WorkerMemory({ server }: { server: ServerStatus | null }) {
  const ram = server ? formatMemory(server.memoryBytes) : "Starting";
  const vram = server ? formatMemory(server.vramBytes) : "Starting";
  const shared = server ? formatMemory(server.sharedGpuBytes) : "N/A";
  return (
    <div className="running-model-card__memory-group">
      <Tooltip content="Process RAM working set (resident memory, including shared or mapped pages)">
        <span className="running-model-card__memory" role="group" aria-label={`RAM: ${ram}`}>
          <span>RAM</span>
          <strong>{ram}</strong>
        </span>
      </Tooltip>
      <Tooltip content={`Dedicated GPU memory. Shared GPU memory: ${shared} (system memory, not VRAM).`}>
        <span className="running-model-card__memory" role="group" aria-label={`VRAM: ${vram}; shared GPU memory: ${shared}`}>
          <span>VRAM</span>
          <strong>{vram}</strong>
        </span>
      </Tooltip>
    </div>
  );
}

export function ServerDashboard({
  servers,
  pendingModelPaths,
  logs,
  selectedPort,
  allModels,
  modelsReady,
  configs,
  serverSettings,
  gatewayRunning,
  onSelectServer,
  onStop,
  onLoadModel,
  onServerSettingsChange,
}: Props) {
  const [loadDialogOpen, setLoadDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const {
    containerRef,
    collapsed,
    panelHeight,
    beginResize,
    toggleCollapsed,
  } = useResizableLogsPanel();

  const runningServers = servers.filter((server) => server.running);
  const pendingModels = allModels.filter(
    (model) =>
      pendingModelPaths.includes(model.path) &&
      !runningServers.some((server) => server.modelPath === model.path),
  );
  const selectedServer =
    runningServers.find((server) => server.port === selectedPort) ?? null;
  const loadedModels = allModels.filter(
    (model) =>
      pendingModelPaths.includes(model.path) ||
      runningServers.some((server) => server.modelPath === model.path),
  );
  const reachableEndpoint = "http://localhost:" + serverSettings.port;

  function copyWithFeedback(value: string, target: string) {
    void navigator.clipboard.writeText(value).then(() => {
      setCopiedTarget(target);
      window.setTimeout(() => {
        setCopiedTarget((current) => (current === target ? null : current));
      }, 1400);
    });
  }

  function copyEndpoint() {
    copyWithFeedback(reachableEndpoint, "endpoint");
  }

  return (
    <section
      className="server-dashboard server-dashboard--runtime"
      ref={containerRef}
    >
      <header className="server-page-header">
        <div className="server-page-header__identity">
          <h1>Server</h1>
          <div className="server-page-header__status">
            <span
              className={
                gatewayRunning
                  ? "server-status-dot is-running"
                  : "server-status-dot"
              }
              aria-hidden="true"
            />
            <span>{gatewayRunning ? "API running" : "API stopped"}</span>
            <code>{reachableEndpoint}</code>
            <IconButton
              className="server-page-header__copy"
              icon={copiedTarget === "endpoint" ? Check : Copy}
              label={
                copiedTarget === "endpoint"
                  ? "Server endpoint copied"
                  : "Copy server endpoint"
              }
              size={13}
              onClick={copyEndpoint}
            />
          </div>
        </div>

        <div className="server-page-header__actions">
          <Button
            variant="secondary"
            size="compact"
            onClick={() => setSettingsDialogOpen(true)}
          >
            <Settings2 size={13} strokeWidth={2} aria-hidden="true" />
            Settings
          </Button>
          <Button
            variant="primary"
            size="compact"
            disabled={modelsReady && allModels.length === 0}
            onClick={() => setLoadDialogOpen(true)}
          >
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            Load Model
          </Button>
        </div>
      </header>

      <div className="running-model-region">
        <div className="running-model-region__heading">
          <h3>Loaded Models</h3>
          <span>{runningServers.length + pendingModels.length}</span>
        </div>

        <div className="running-model-stack">
          {runningServers.length === 0 && pendingModels.length === 0 ? (
            <EmptyState
              className="server-empty-state"
              size="compact"
              title="No models are currently loaded."
              description={allModels.length > 0 ? "Use Load Model to start a local GGUF." : "Download or add a GGUF model first."}
            />
          ) : (
            <>
              {pendingModels.map((model) => (
                <Card variant="outline" role="article"
                  className="running-model-card running-model-card--pending"
                  key={`pending-${model.path}`}
                >
                  <div className="running-model-card__top">
                    <span className="running-model-card__state is-loading">
                      Loading
                    </span>
                    <ChevronRight
                      size={14}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </div>

                  <div className="running-model-card__bottom">
                    <div className="running-model-card__identity-group">
                      <Badge className="running-model-card__model-type">
                        {model.category}
                      </Badge>
                      <span className="running-model-card__model-name-badge">
                        <strong className="running-model-card__model-name">
                          {modelDisplayName(model.path)}
                        </strong>
                      </span>
                      {model.quantization && model.quantization !== "Unknown" ? (
                        <Badge className="running-model-card__capability">
                          {model.quantization}
                        </Badge>
                      ) : null}
                      {model.supportsMtp ? (
                        <Badge className="running-model-card__capability">
                          MTP
                        </Badge>
                      ) : null}
                      {model.supportsVision ? (
                        <span
                          className="running-model-card__capability running-model-card__capability--vision"
                          title="Vision capable"
                          aria-label="Vision capable"
                        >
                          <Eye size={13} strokeWidth={1.9} aria-hidden="true" />
                        </span>
                      ) : null}
                      {model.supportsTools ? (
                        <span
                          className="running-model-card__capability running-model-card__capability--tools"
                          title="Tool-use indicators detected in the chat template or metadata; training and runtime compatibility are not verified"
                          aria-label="Tool-use indicators detected; not verified"
                        >
                          <Hammer size={13} strokeWidth={1.9} aria-hidden="true" />
                        </span>
                      ) : null}
                    </div>

                    <div className="running-model-card__actions">
                      <WorkerMemory server={null} />
                      <Button
                        className="running-model-card__stop"
                        variant="danger"
                        size="compact"
                        disabled
                      >
                        <Square size={12} strokeWidth={2} aria-hidden="true" />
                        Stop
                      </Button>
                    </div>
                  </div>
                </Card>
              ))}

              {runningServers.map((server) => {
                const model = allModels.find(
                  (candidate) => candidate.path === server.modelPath,
                );
                const modelName = modelDisplayName(server.modelPath);
                const quantization = model?.quantization || server.quantization;
                const supportsMtp = model?.supportsMtp ?? server.supportsMtp;
                const supportsVision =
                  model?.supportsVision ?? server.supportsVision;
                const supportsTools =
                  model?.supportsTools ?? server.supportsTools;
                return (
                <Card variant="outline" role="article"
                  className={
                    selectedPort === server.port
                      ? "running-model-card is-selected"
                      : "running-model-card"
                  }
                  key={server.port}
                  onClick={(event) => {
                    if (
                      event.target instanceof Element &&
                      event.target.closest("button")
                    ) {
                      return;
                    }

                    onSelectServer(server.port);
                  }}
                >
                  <Button variant="ghost"
                    className="running-model-card__top"
                    type="button"
                    onClick={() => onSelectServer(server.port)}
                  >
                    <span
                      className={
                        server.state === "loading"
                          ? "running-model-card__state is-loading"
                          : "running-model-card__state"
                      }
                    >
                      {server.state === "loading" ? "Loading" : "Ready"}
                    </span>
                    <ChevronRight
                      size={14}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </Button>

                  <div className="running-model-card__bottom">
                    <div className="running-model-card__identity-group">
                      <Badge className="running-model-card__model-type">
                        {model?.category ?? server.modelCategory}
                      </Badge>
                      <Button variant="ghost"
                        className="running-model-card__model-name-badge"
                        type="button"
                        onClick={() => onSelectServer(server.port)}
                      >
                        <strong className="running-model-card__model-name">
                          {modelName}
                        </strong>
                      </Button>
                      {quantization && quantization !== "Unknown" ? (
                        <Badge className="running-model-card__capability">
                          {quantization}
                        </Badge>
                      ) : null}
                      {server.runtimeFallback ? (
                        <span
                          className="running-model-card__capability"
                          title={server.runtimeFallback}
                          aria-label={server.runtimeFallback}
                        >
                          {server.runtimeId.split("-").pop()?.toUpperCase()} fallback
                        </span>
                      ) : null}
                      {supportsMtp ? (
                        <Badge className="running-model-card__capability">
                          MTP
                        </Badge>
                      ) : null}
                      {supportsVision ? (
                        <span
                          className="running-model-card__capability running-model-card__capability--vision"
                          title="Vision capable"
                          aria-label="Vision capable"
                        >
                          <Eye size={13} strokeWidth={1.9} aria-hidden="true" />
                        </span>
                      ) : null}
                      {supportsTools ? (
                        <span
                          className="running-model-card__capability running-model-card__capability--tools"
                          title="Tool-use indicators detected in the chat template or metadata; training and runtime compatibility are not verified"
                          aria-label="Tool-use indicators detected; not verified"
                        >
                          <Hammer size={13} strokeWidth={1.9} aria-hidden="true" />
                        </span>
                      ) : null}
                      <IconButton
                        className="running-model-card__model-copy"
                        icon={
                          copiedTarget === `model:${server.port}` ? Check : Copy
                        }
                        label={
                          copiedTarget === `model:${server.port}`
                            ? "API model ID copied"
                            : "Copy API model ID"
                        }
                        size={12}
                        onClick={() =>
                          copyWithFeedback(
                            server.modelId,
                            `model:${server.port}`,
                          )
                        }
                      />
                    </div>

                    <div className="running-model-card__actions">
                      <WorkerMemory server={server} />
                      <Button
                        className="running-model-card__stop"
                        variant="danger"
                        size="compact"
                        onClick={() => void onStop(server.port)}
                      >
                        <Square size={12} strokeWidth={2} aria-hidden="true" />
                        Stop
                      </Button>
                    </div>
                  </div>
                </Card>
                );
              })}
            </>
          )}
        </div>

        <SupportedEndpointsPanel />
      </div>

      {!collapsed ? (
        <div
          className="server-logs-resizer"
          role="separator"
          aria-label="Resize API logs panel"
          aria-orientation="horizontal"
          onPointerDown={beginResize}
        />
      ) : null}

      <ServerLogsPanel
        server={selectedServer}
        logs={logs}
        collapsed={collapsed}
        height={panelHeight}
        onToggleCollapsed={toggleCollapsed}
      />

      <LoadModelDialog
        open={loadDialogOpen}
        allModels={allModels}
        modelsReady={modelsReady}
        loadedModels={loadedModels}
        servers={runningServers}
        configs={configs}
        onClose={() => setLoadDialogOpen(false)}
        onStop={onStop}
        onLoad={(model, config) => void onLoadModel(model, config)}
      />

      <ServerSettingsDialog
        open={settingsDialogOpen}
        settings={serverSettings}
        onClose={() => setSettingsDialogOpen(false)}
        onChange={onServerSettingsChange}
      />
    </section>
  );
}
