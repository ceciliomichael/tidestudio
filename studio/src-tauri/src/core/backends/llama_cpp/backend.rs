use super::process::spawn_llama_server;
use crate::core::{
    backends::{InferenceBackend, ManagedInference},
    config::ServerConfig,
    runtimes::select_runtime,
};

pub(super) fn effective_launch(
    config: &ServerConfig,
) -> Result<
    (
        std::path::PathBuf,
        &'static str,
        Option<String>,
        ServerConfig,
    ),
    String,
> {
    let runtime = select_runtime(config)?;
    let mut effective = config.clone();
    effective.gpu_layers = runtime.gpu_layers;
    if effective.gpu_layers == Some(0) {
        effective.flash_attention = false;
    }
    Ok((
        runtime.executable,
        runtime.id,
        runtime.fallback_reason,
        effective,
    ))
}

#[derive(Default)]
pub struct LlamaCppBackend;

impl InferenceBackend for LlamaCppBackend {
    fn id(&self) -> &'static str {
        "llama.cpp"
    }

    fn start(&self, config: &ServerConfig) -> Result<Box<dyn ManagedInference>, String> {
        let (executable, runtime_id, fallback, selected_config) = effective_launch(config)?;
        let instance = spawn_llama_server(&executable, &selected_config, runtime_id, fallback)?;

        Ok(Box::new(instance))
    }
}
