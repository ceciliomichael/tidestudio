import { useEffect, useState } from "react";
import { estimateModelLoadMemory, type RuntimeMemoryEstimate, type ServerConfig } from "../../lib/tauri";

let inFlight: Promise<RuntimeMemoryEstimate> | null = null;

/** Debounce edits and allow at most one native planner, even across dialog
 * remounts. Once a configuration becomes obsolete it cannot publish a result. */
export function useRuntimeMemoryEstimate(config: ServerConfig, enabled: boolean) {
  const key = enabled ? JSON.stringify(config) : "";
  const [sample, setSample] = useState<{ key: string; estimate: RuntimeMemoryEstimate } | null>(null);

  useEffect(() => {
    if (!key) return;
    let obsolete = false;
    const timer = window.setTimeout(async () => {
      while (inFlight) {
        try { await inFlight; } catch { /* previous request has its own handler */ }
        if (obsolete) return;
      }
      if (obsolete) return;
      const request = estimateModelLoadMemory(JSON.parse(key) as ServerConfig);
      inFlight = request;
      try {
        const estimate = await request;
        if (!obsolete) setSample({ key, estimate });
      } catch {
        if (!obsolete) setSample({ key, estimate: {
          runtimeId: null, effectiveGpuLayers: null, gpuBytes: null, totalBytes: null,
          status: "unavailable", detail: "The runtime planner could not be completed.",
        } });
      } finally {
        if (inFlight === request) inFlight = null;
      }
    }, 300);
    return () => { obsolete = true; window.clearTimeout(timer); };
  }, [key]);

  return sample?.key === key ? sample.estimate : !enabled ? {
    runtimeId: null, effectiveGpuLayers: null, gpuBytes: null, totalBytes: null,
    status: "unavailable" as const, detail: "Set valid load settings to estimate memory.",
  } : null;
}
