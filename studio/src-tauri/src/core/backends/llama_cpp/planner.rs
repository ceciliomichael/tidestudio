use super::{backend::effective_launch, process::add_base_load_args};
use crate::core::{
    config::{ServerConfig, SpeculativeMode},
    models::model_id,
    process::hide_console,
};
use serde::Serialize;
use std::{
    collections::HashSet,
    io::Read,
    process::{Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

const MIB: u64 = 1024 * 1024;
const MAX_OUTPUT: usize = 64 * 1024;
// Source-reviewed no-allocation planners and their identical stdout protocol.
// stock: ggml-org/llama.cpp @ d81235049
// Prism: PrismML-Eng/llama.cpp @ adfffbe41
const STOCK_BUILDS: &[&str] = &[
    "(build 11429, commit d81235049)",
    "(build 11856, commit 3642238cc)",
    "(build 11860, commit df9beac71)",
    "(build 13844, commit 4a1463166)",
];
const PRISM_BUILD: &str = "(build 10743, commit adfffbe41)";
static PLANNER: Mutex<()> = Mutex::new(());

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeMemoryEstimate {
    pub runtime_id: Option<String>,
    pub effective_gpu_layers: Option<i32>,
    pub effective_flash_attention: Option<bool>,
    pub gpu_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub status: &'static str,
    pub detail: String,
}

impl RuntimeMemoryEstimate {
    fn unavailable(detail: impl Into<String>) -> Self {
        Self {
            runtime_id: None,
            effective_gpu_layers: None,
            effective_flash_attention: None,
            gpu_bytes: None,
            total_bytes: None,
            status: "unavailable",
            detail: detail.into(),
        }
    }
}

#[derive(Default, Debug, PartialEq, Eq)]
struct PlannedMemory {
    gpu_weights: u64,
    total_weights: u64,
    gpu_total: u64,
    total: u64,
}

/// Known b11429 fit-print stdout is one row per device, with integer MiB
/// of weights, context and scratch buffers, followed by exactly one Host row.
/// Reject malformed or unexpected output rather than guess at an allocation.
fn parse_fit_print(output: &str) -> Option<PlannedMemory> {
    let mut memory = PlannedMemory::default();
    let mut names = HashSet::new();
    for line in output.lines().filter(|line| !line.trim().is_empty()) {
        if names.contains("Host") {
            return None;
        }
        let fields: Vec<_> = line.split_whitespace().collect();
        let [name, model, context, compute] = fields.as_slice() else {
            return None;
        };
        if *name != "Host"
            && !name.starts_with("CUDA")
            && !name.starts_with("Vulkan")
            && !name.starts_with("ROCm")
            && !name.starts_with("HIP")
        {
            return None;
        }
        if !names.insert(*name) {
            return None;
        }
        let weights = model.parse::<u64>().ok()?.checked_mul(MIB)?;
        let ctx = context.parse::<u64>().ok()?.checked_mul(MIB)?;
        let scratch = compute.parse::<u64>().ok()?.checked_mul(MIB)?;
        let total = weights.checked_add(ctx)?.checked_add(scratch)?;
        memory.total_weights = memory.total_weights.checked_add(weights)?;
        memory.total = memory.total.checked_add(total)?;
        if *name != "Host" {
            memory.gpu_weights = memory.gpu_weights.checked_add(weights)?;
            memory.gpu_total = memory.gpu_total.checked_add(total)?;
        }
    }
    if !names.contains("Host") || memory.total_weights == 0 {
        return None;
    }
    Some(memory)
}

fn drain(stream: impl Read + Send + 'static) -> thread::JoinHandle<Option<Vec<u8>>> {
    thread::spawn(move || {
        let mut reader = stream;
        let mut bytes = Vec::new();
        let mut buffer = [0u8; 4096];
        loop {
            let n = reader.read(&mut buffer).ok()?;
            if n == 0 {
                break;
            }
            let keep = n.min(MAX_OUTPUT.saturating_sub(bytes.len()));
            bytes.extend_from_slice(&buffer[..keep]);
        }
        (bytes.len() < MAX_OUTPUT).then_some(bytes)
    })
}

fn bounded_output(command: &mut Command, timeout: Duration) -> Option<(Vec<u8>, Vec<u8>)> {
    hide_console(command);
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    let stdout = drain(child.stdout.take()?);
    let stderr = drain(child.stderr.take()?);
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let out = stdout.join().ok()??;
    let err = stderr.join().ok()??;
    status?.success().then_some((out, err))
}

fn runtime_version(executable: &std::path::Path) -> Option<String> {
    let (stdout, stderr) = bounded_output(
        Command::new(executable).arg("--version"),
        Duration::from_secs(4),
    )?;
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&stdout),
        String::from_utf8_lossy(&stderr)
    );
    let line = text
        .lines()
        .find(|line| line.trim().starts_with("version:"))?;
    Some(line.get(line.find("(build ")?..)?.trim().to_string())
}

// Keep the helper strictly informational. The server's unrestricted extra
// arguments might change its model source, load actual weights, or use another
// parameter contract. Only known memory-only cache flags may be forwarded.
fn supported_extra_args(args: &[String]) -> bool {
    let mut args = args.iter().map(String::as_str);
    while let Some(arg) = args.next() {
        match arg {
            "--cache-type-k" | "-ctk" | "--cache-type-v" | "-ctv" => {
                if !args.next().is_some_and(|value| {
                    matches!(
                        value,
                        "f32"
                            | "f16"
                            | "bf16"
                            | "q8_0"
                            | "q4_0"
                            | "q4_1"
                            | "q5_0"
                            | "q5_1"
                            | "iq4_nl"
                    )
                }) {
                    return false;
                }
            }
            "--no-kv-offload" | "--kv-offload" | "--swa-full" => {}
            _ => return false,
        }
    }
    true
}

pub fn estimate_runtime_memory(config: ServerConfig) -> RuntimeMemoryEstimate {
    let Ok(_guard) = PLANNER.try_lock() else {
        return RuntimeMemoryEstimate::unavailable("Another memory estimate is still finishing.");
    };
    if model_id(&config.model_path).is_err() {
        return RuntimeMemoryEstimate::unavailable(
            "Selected GGUF is not in the managed model directory.",
        );
    }
    let (executable, runtime_id, fallback, mut effective) = match effective_launch(&config) {
        Ok(value) => value,
        Err(reason) => return RuntimeMemoryEstimate::unavailable(reason),
    };
    let mut result = RuntimeMemoryEstimate {
        runtime_id: Some(runtime_id.to_string()),
        effective_gpu_layers: effective.gpu_layers,
        effective_flash_attention: Some(effective.flash_attention),
        gpu_bytes: None,
        total_bytes: None,
        status: "unavailable",
        detail: String::new(),
    };
    let reason = |reason: &str| {
        if let Some(fallback) = &fallback {
            format!("{reason} {fallback}")
        } else {
            reason.to_string()
        }
    };
    // Only a reviewed runtime build has a known no-allocation implementation.
    // Do not execute a helper from another branch or accept arbitrary CLI flags.
    let reviewed = if runtime_id.starts_with("llama-") {
        STOCK_BUILDS
    } else if runtime_id.starts_with("prism-") {
        &[PRISM_BUILD]
    } else {
        result.detail = reason("The selected runtime branch has no verified memory planner.");
        return result;
    };
    if effective.model_category != "LLM" || effective.speculative_mode == SpeculativeMode::Mtp {
        result.detail = reason(
            "The runtime planner cannot reproduce embedding, decision, or MTP server initialization.",
        );
        return result;
    }
    if !supported_extra_args(&effective.extra_args)
        || std::env::vars_os().any(|(name, _)| name.to_string_lossy().starts_with("LLAMA_ARG_"))
    {
        result.detail = reason(
            "Additional llama.cpp arguments or environment overrides prevent a faithful estimate.",
        );
        return result;
    }
    if effective.context_size.is_none()
        || effective.context_size == Some(0)
        || effective.gpu_layers.is_none()
        || effective.gpu_layers.is_some_and(|n| n < 0)
    {
        result.detail =
            reason("Automatic context or GPU placement is decided by runtime fitting during load.");
        return result;
    }
    // A separate draft worker changes context allocation. Existing GGUF
    // metadata can estimate both sets of weights and the target KV only.
    // Do not present a native total from the target planner alone.
    if effective.speculative_mode == SpeculativeMode::Draft {
        if runtime_id.starts_with("llama-")
            && effective.draft_gpu_layers.is_some_and(|layers| layers >= 0)
            && !(effective.gpu_layers == Some(0) && effective.draft_gpu_layers != Some(0))
            && model_id(&effective.draft_model_path).is_ok()
        {
            result.status = "metadata";
        }
        result.detail = reason(
            "Speculative draft initialization is not covered by the native planner; metadata may cover target and companion weights and target KV, but not draft KV or compute.",
        );
        return result;
    }
    let helper = executable.with_file_name(if cfg!(windows) {
        "llama-fit-params.exe"
    } else {
        "llama-fit-params"
    });
    let version = runtime_version(&executable);
    if !helper.is_file()
        || !version
            .as_deref()
            .is_some_and(|version| reviewed.contains(&version))
        || runtime_version(&helper) != version
    {
        if runtime_id.starts_with("llama-") {
            result.status = "metadata";
        }
        result.detail = reason(
            "No verified version-matched no-allocation memory planner is installed; only a metadata estimate is possible.",
        );
        return result;
    }

    let auto_slots = effective.parallel_slots.is_none();
    if auto_slots {
        // The stock server chooses four unified-KV slots automatically, but
        // fit-params exposes no --kv-unified option. Only weights are faithful.
        effective.parallel_slots = Some(4);
    }
    let mut command = Command::new(helper);
    command.arg("--model").arg(&effective.model_path);
    add_base_load_args(&mut command, &effective);
    command
        .args(&effective.extra_args)
        .args(["--fit-print", "on"]);
    let planned = bounded_output(&mut command, Duration::from_secs(12))
        .and_then(|(stdout, _)| parse_fit_print(&String::from_utf8_lossy(&stdout)));
    let Some(planned) = planned else {
        result.detail =
            reason("The installed runtime could not estimate this model without allocating it.");
        return result;
    };

    if auto_slots {
        result.status = "partial";
        result.gpu_bytes = Some(planned.gpu_weights);
        result.total_bytes = Some(planned.total_weights);
        result.detail = reason(
            "Weights only: the server's automatic unified KV and scratch allocations are not represented by this planner.",
        );
    } else {
        result.status = "estimated";
        result.gpu_bytes = Some(planned.gpu_total);
        result.total_bytes = Some(planned.total);
        result.detail = reason(
            "Requested layout: weights, context and conservative compute buffers from the matching runtime. The server can reserve less scratch memory; driver/process overhead and runtime fitting may change actual usage.",
        );
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parsed_native_rows_include_host_and_every_accelerator() {
        let value = parse_fit_print("CUDA0 3708 704 352 \nVulkan0 5 6 7\nHost 517 0 28\n").unwrap();
        assert_eq!(value.gpu_weights, 3713 * MIB);
        assert_eq!(value.gpu_total, 4782 * MIB);
        assert_eq!(value.total_weights, 4230 * MIB);
        assert_eq!(value.total, 5327 * MIB);
        assert_eq!(parse_fit_print("Host 12 1 2\n").unwrap().gpu_total, 0);
    }

    #[test]
    fn rejects_partial_duplicate_and_untrusted_output() {
        for bad in [
            "CUDA0 1 2 3",
            "Host 1 2 3\nHost 1 2 3",
            "CUDA0 1 2 3\nCUDA0 2 3 4\nHost 2 3 4",
            "CUDA0 -1 2 3\nHost 2 3 4",
            "Host 99999999999999999999 0 0",
            "warning\nHost 1 1 1",
        ] {
            assert!(parse_fit_print(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn cache_overrides_only() {
        assert!(supported_extra_args(&[
            "--cache-type-k".into(),
            "q8_0".into(),
            "--swa-full".into()
        ]));
        assert!(!supported_extra_args(&[
            "--model".into(),
            "another.gguf".into()
        ]));
        assert!(!supported_extra_args(&["--fit-print".into(), "off".into()]));
        assert!(!supported_extra_args(&[
            "--cache-type-k".into(),
            "--model".into()
        ]));
    }

    #[test]
    #[ignore = "requires an existing local GGUF and matching runtime"]
    fn actual_no_alloc_planner() {
        let path = std::env::var("TIDESTUDIO_PLANNER_TEST_MODEL").expect("local model path");
        let directory = std::path::Path::new(&path)
            .parent()
            .unwrap()
            .to_str()
            .unwrap();
        crate::core::paths::initialize_models_dir(Some(directory)).unwrap();
        let config: ServerConfig = serde_json::from_value(serde_json::json!({
            "modelPath": path,
            "modelName": "local fixture",
            "modelCategory": "LLM",
            "contextSize": 4096,
            "gpuLayers": 99,
            "parallelSlots": 1,
            "flashAttention": true,
        }))
        .unwrap();
        let explicit = estimate_runtime_memory(config.clone());
        println!("explicit {explicit:?}");
        assert_eq!(explicit.status, "estimated");
        assert!(explicit.total_bytes.unwrap() > 0);
        let automatic = estimate_runtime_memory(ServerConfig {
            parallel_slots: None,
            ..config
        });
        println!("automatic {automatic:?}");
        assert_eq!(automatic.status, "partial");
        assert!(automatic.total_bytes.unwrap() < explicit.total_bytes.unwrap());
    }
}
