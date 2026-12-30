import {
  Boxes,
  Copy,
  ExternalLink,
  FolderOpen,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/components/badge/Badge";
import { Button as SurfaceButton } from "../../components/ui/components/button/Button";
import { DropdownMenu, type MenuItem } from "../../components/ui/components/dropdown-menu/DropdownMenu";
import { EmptyState } from "../../components/ui/components/empty-state/EmptyState";
import { Table } from "../../components/ui/components/table/Table";
import { Modal } from "../../components/ui/Modal";
import {
  modelDisplayName,
  modelFileName,
  type CatalogModel,
} from "./types";

type Props = {
  models: CatalogModel[];
  selectedId: string;
  onSelect: (id: string) => void;
  onDelete: (model: CatalogModel) => Promise<void>;
};

function normalizedPath(path: string) {
  return path.replaceAll("\\", "/");
}

function managedRelativePath(path: string) {
  const normalized = normalizedPath(path);
  const marker = "/models/";
  const index = normalized.toLowerCase().lastIndexOf(marker);
  return index >= 0 ? normalized.slice(index + marker.length) : normalized;
}

function modelIdentifier(model: CatalogModel) {
  return modelDisplayName(model.path);
}

function repositoryLink(model: CatalogModel) {
  const parts = managedRelativePath(model.path).split("/").filter(Boolean);
  if (parts.length < 3) return null;

  if (parts[0].toLowerCase() === "modelscope" && parts.length >= 4) {
    return {
      label: "Open on ModelScope",
      url: `https://modelscope.cn/models/${parts[1]}/${parts[2]}`,
    };
  }

  return {
    label: "Open on Hugging Face",
    url: `https://huggingface.co/${parts[0]}/${parts[1]}`,
  };
}

function ModelActionsMenu({
  model,
  onRequestDelete,
}: {
  model: CatalogModel;
  onRequestDelete: () => void;
}) {
  const repository = repositoryLink(model);
  const iconProps = { size: 15, strokeWidth: 1.8, "aria-hidden": true } as const;
  const items: MenuItem[] = [
    { id: "reveal", label: "Open in File Explorer", icon: <FolderOpen {...iconProps} />, onSelect: () => { void revealItemInDir(model.path); } },
    { id: "identifier", label: "Copy Default Identifier", icon: <Copy {...iconProps} />, onSelect: () => { void navigator.clipboard.writeText(modelIdentifier(model)); } },
    { id: "path", label: "Copy Absolute Path", icon: <Copy {...iconProps} />, onSelect: () => { void navigator.clipboard.writeText(model.path); } },
  ];
  if (repository) {
    items.push({ id: "repository", label: repository.label, icon: <ExternalLink {...iconProps} />, onSelect: () => { void openUrl(repository.url); } });
  }
  items.push({ id: "delete", label: "Delete", icon: <Trash2 {...iconProps} />, danger: true, separatorBefore: true, onSelect: onRequestDelete });

  return (
    <DropdownMenu
      label={`Actions for ${modelDisplayName(model.path)}`}
      align="end"
      className="studio-model-actions"
      iconOnly
      triggerContent={<MoreHorizontal {...iconProps} />}
      triggerProps={{ size: "sm", variant: "ghost", className: "studio-model-actions__trigger" }}
      items={items}
    />
  );
}

const COLUMNS = ["Model", "Publisher", "Type", "Params", "Quant", "Context Length", "Size", "Actions"];

export function ModelLibrary({
  models,
  selectedId,
  onSelect,
  onDelete,
}: Props) {
  const [deleteTarget, setDeleteTarget] = useState<CatalogModel | null>(null);
  const [deleting, setDeleting] = useState(false);
  async function confirmDelete() {
    if (!deleteTarget || deleting) return;

    setDeleting(true);
    try {
      await onDelete(deleteTarget);
      setDeleteTarget(null);
    } catch {
      // The parent surfaces the error; keep this confirmation open for retry.
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="model-catalog">
      <header className="page-heading model-catalog__page-heading">
        <div>
          <h1>Models</h1>
          <p>GGUF models available in TideStudio&apos;s managed library.</p>
        </div>
        <Badge variant="soft">{models.length} {models.length === 1 ? "model" : "models"}</Badge>
      </header>

      {models.length === 0 ? (
        <EmptyState
          className="studio-models-empty"
          title="No local models"
          description="No GGUF models found in TideStudio's models directory."
          icon={<Boxes size={20} />}
        />
      ) : (
        <Table
          aria-label="Managed GGUF models"
          columns={COLUMNS}
          className="studio-models-table"
          wrapperClassName="studio-models-table-wrap"
          variant="flat"
          density="compact"
        >
          {models.map((model) => (
            <tr
              key={model.id}
              data-selected={model.id === selectedId}
              onClick={() => onSelect(model.id)}
            >
              <td>
                <SurfaceButton
                  variant="ghost"
                  size="sm"
                  align="start"
                  className="studio-models-table__name"
                  title={modelFileName(model.path)}
                  aria-pressed={model.id === selectedId}
                >
                  {modelDisplayName(model.path)}
                </SurfaceButton>
              </td>
              <td title={model.publisher}>{model.publisher}</td>
              <td><Badge variant="soft">{model.category}</Badge></td>
              <td>{model.parameters}</td>
              <td>{model.quantization}</td>
              <td>{model.contextLength}</td>
              <td>{model.size}</td>
              <td onClick={(event) => event.stopPropagation()}>
                <ModelActionsMenu model={model} onRequestDelete={() => setDeleteTarget(model)} />
              </td>
            </tr>
          ))}
        </Table>
      )}

      <Modal
        title="Delete Model"
        open={deleteTarget !== null}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        className="model-delete-modal"
      >
        <div className="model-delete-modal__body">
          <p>
            Delete <strong>{deleteTarget ? modelDisplayName(deleteTarget.path) : ""}</strong> from
            TideStudio&apos;s managed model library?
          </p>
          <p>
            Only this GGUF file and its TideStudio settings sidecar will move to the Recycle Bin.
            The folder, other models, projectors, and MTP companions will stay in place.
          </p>
          <p className="model-delete-modal__path">
            {deleteTarget?.path}
          </p>
        </div>
        <div className="model-delete-modal__actions">
          <Button
            size="compact"
            disabled={deleting}
            onClick={() => setDeleteTarget(null)}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="compact"
            disabled={deleting}
            onClick={() => void confirmDelete()}
          >
            {deleting ? "Deleting..." : "Delete"}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
