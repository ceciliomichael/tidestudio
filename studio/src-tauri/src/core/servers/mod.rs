mod memory;
mod registry;

pub use registry::{ServerLifecycle, ServerRegistry, ServerStatus};

/// Sample native counters outside the server mutex, then attach data only to
/// the same registered process if it remains alive after the sample.
pub(crate) fn populate_live_memory(
    statuses: &mut [ServerStatus],
    registry: &std::sync::Mutex<ServerRegistry>,
) -> Result<(), String> {
    let pids: Vec<_> = statuses
        .iter()
        .filter(|status| status.running)
        .map(|status| status.pid)
        .collect();
    if pids.is_empty() {
        return Ok(());
    }
    let snapshot = memory::sample(&pids);
    let mut registry = registry.lock().map_err(|_| "server lock poisoned")?;
    for status in statuses.iter_mut().filter(|status| status.running) {
        if registry.still_running(status) {
            if let Some(sample) = snapshot.get(&status.pid) {
                status.memory_bytes = sample.ram_bytes;
                status.vram_bytes = sample.vram_bytes;
                status.shared_gpu_bytes = sample.shared_gpu_bytes;
            }
        } else {
            // The worker stopped or was replaced while the native sample ran.
            // Do not return an obsolete live worker to the renderer.
            status.running = false;
        }
    }
    Ok(())
}
