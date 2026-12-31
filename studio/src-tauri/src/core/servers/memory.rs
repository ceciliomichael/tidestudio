//! Live worker telemetry. These counters are independent of GGUF pre-load estimates.
use std::collections::HashMap;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

#[derive(Clone, Copy, Debug, Default)]
pub(super) struct ProcessMemory {
    pub ram_bytes: Option<u64>,
    pub vram_bytes: Option<u64>,
    pub shared_gpu_bytes: Option<u64>,
}

/// Capture all managed worker processes in one native memory snapshot.
pub(super) fn sample(pids: &[u32]) -> HashMap<u32, ProcessMemory> {
    if pids.is_empty() {
        return HashMap::new();
    }
    let mut native_pids: Vec<_> = pids.iter().map(|&pid| Pid::from_u32(pid)).collect();
    native_pids.sort_unstable();
    native_pids.dedup();
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&native_pids),
        true,
        ProcessRefreshKind::nothing().with_memory(),
    );
    let (dedicated, shared) = gpu::memory();
    pids.iter()
        .map(|&pid| {
            let ram_bytes = system
                .process(Pid::from_u32(pid))
                .map(|p| p.memory())
                .filter(|&bytes| bytes > 0);
            let vram_bytes =
                ram_bytes.and_then(|_| dedicated.as_ref().and_then(|sample| sample.get(pid)));
            let shared_gpu_bytes =
                ram_bytes.and_then(|_| shared.as_ref().and_then(|sample| sample.get(pid)));
            (
                pid,
                ProcessMemory {
                    ram_bytes,
                    vram_bytes,
                    shared_gpu_bytes,
                },
            )
        })
        .collect()
}

#[cfg(any(windows, test))]
fn instance_pid(instance: &str) -> Option<u32> {
    // GPU Process Memory instances have pid_<PID>_luid_<...>_phys_<adapter>.
    // Splitting at '_' avoids matching e.g. pid_42 with pid_420.
    let (pid, _) = instance.strip_prefix("pid_")?.split_once("_luid_")?;
    pid.parse().ok()
}

/// A successfully collected snapshot can report zero for PIDs that have no
/// GPU allocation. A failed collection or invalid matching row is unknown.
#[derive(Default)]
struct DedicatedMemory {
    bytes: HashMap<u32, Option<u64>>,
}

impl DedicatedMemory {
    #[cfg(any(windows, test))]
    fn insert(&mut self, pid: u32, bytes: Option<u64>) {
        let total = self.bytes.entry(pid).or_insert(Some(0));
        *total = total.and_then(|previous| bytes.and_then(|value| previous.checked_add(value)));
    }

    fn get(&self, pid: u32) -> Option<u64> {
        self.bytes.get(&pid).copied().unwrap_or(Some(0))
    }
}

#[cfg(not(windows))]
mod gpu {
    use super::DedicatedMemory;
    pub(super) fn memory() -> (Option<DedicatedMemory>, Option<DedicatedMemory>) {
        (None, None)
    }
}

#[cfg(windows)]
mod gpu {
    use super::{DedicatedMemory, instance_pid};
    use std::{mem::size_of, ptr, slice};
    use windows_sys::Win32::System::Performance::{
        PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_LARGE,
        PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA, PdhAddEnglishCounterW, PdhCloseQuery,
        PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
    };

    struct Query(PDH_HQUERY);

    impl Drop for Query {
        fn drop(&mut self) {
            unsafe {
                PdhCloseQuery(self.0);
            }
        }
    }

    fn add_counter(query: &Query, path: &str) -> Option<PDH_HCOUNTER> {
        let path: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
        let mut counter: PDH_HCOUNTER = ptr::null_mut();
        if unsafe { PdhAddEnglishCounterW(query.0, path.as_ptr(), 0, &mut counter) } != 0 {
            return None;
        }
        Some(counter)
    }

    /// WDDM process-specific dedicated and shared GPU allocation counters.
    /// Collect both in one native query, preserving their distinct meanings.
    pub(super) fn memory() -> (Option<DedicatedMemory>, Option<DedicatedMemory>) {
        let mut query = ptr::null_mut();
        if unsafe { PdhOpenQueryW(ptr::null(), 0, &mut query) } != 0 {
            return (None, None);
        }
        let query = Query(query);
        let dedicated = add_counter(&query, r"\GPU Process Memory(*)\Dedicated Usage");
        let shared = add_counter(&query, r"\GPU Process Memory(*)\Shared Usage");
        if (dedicated.is_none() && shared.is_none()) || unsafe { PdhCollectQueryData(query.0) } != 0
        {
            return (None, None);
        }
        (
            dedicated.and_then(read_counter),
            shared.and_then(read_counter),
        )
    }

    fn read_counter(counter: PDH_HCOUNTER) -> Option<DedicatedMemory> {
        let mut required = 0u32;
        let mut count = 0u32;
        if unsafe {
            PdhGetFormattedCounterArrayW(
                counter,
                PDH_FMT_LARGE,
                &mut required,
                &mut count,
                ptr::null_mut(),
            )
        } != PDH_MORE_DATA
        {
            return None;
        }
        // PDH returns a packed array of items plus UTF-16 instance names.
        // A usize buffer guarantees pointer/64-bit alignment on Windows x64.
        // Retry a changing instance list but never allocate arbitrary sizes.
        for _ in 0..3 {
            if required == 0 || required > 16 * 1024 * 1024 {
                return None;
            }
            let mut storage = vec![0usize; (required as usize).div_ceil(size_of::<usize>())];
            let items = storage.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
            let mut available = (storage.len() * size_of::<usize>()) as u32;
            let status = unsafe {
                PdhGetFormattedCounterArrayW(
                    counter,
                    PDH_FMT_LARGE,
                    &mut available,
                    &mut count,
                    items,
                )
            };
            if status == PDH_MORE_DATA {
                required = available;
                continue;
            }
            if status != 0
                || count as usize
                    > storage.len() * size_of::<usize>() / size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>()
            {
                return None;
            }
            let start = storage.as_ptr() as usize;
            let end = start + storage.len() * size_of::<usize>();
            let mut result = DedicatedMemory::default();
            for item in unsafe { slice::from_raw_parts(items, count as usize) } {
                let name_address = item.szName as usize;
                if name_address < start
                    || name_address >= end
                    || name_address % size_of::<u16>() != 0
                {
                    return None;
                }
                let name = unsafe {
                    slice::from_raw_parts(item.szName, (end - name_address) / size_of::<u16>())
                };
                let terminator = name.iter().position(|&unit| unit == 0)?;
                let instance = String::from_utf16(&name[..terminator]).ok()?;
                let Some(pid) = instance_pid(&instance) else {
                    continue;
                };
                let bytes = if matches!(
                    item.FmtValue.CStatus,
                    PDH_CSTATUS_VALID_DATA | PDH_CSTATUS_NEW_DATA
                ) {
                    u64::try_from(unsafe { item.FmtValue.Anonymous.largeValue }).ok()
                } else {
                    None
                };
                result.insert(pid, bytes);
            }
            return Some(result);
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sums_only_exact_pid_and_all_adapters() {
        let mut memory = DedicatedMemory::default();
        for (name, bytes) in [
            ("pid_42_luid_0x01_phys_0", 100),
            ("pid_42_luid_0x02_phys_1", 250),
            ("pid_420_luid_0x01_phys_0", 900),
        ] {
            memory.insert(instance_pid(name).unwrap(), Some(bytes));
        }
        assert_eq!(memory.get(42), Some(350));
        assert_eq!(memory.get(420), Some(900));
        assert_eq!(memory.get(41), Some(0));
    }

    #[test]
    fn invalid_matching_rows_are_never_reported_as_zero() {
        let mut memory = DedicatedMemory::default();
        memory.insert(42, Some(500));
        memory.insert(42, None);
        assert_eq!(memory.get(42), None);
        assert_eq!(instance_pid("not_a_process"), None);
    }

    #[test]
    fn samples_current_process_without_creating_a_worker() {
        let pid = std::process::id();
        let start = std::time::Instant::now();
        let snapshot = sample(&[pid]);
        assert!(snapshot[&pid].ram_bytes.is_some_and(|bytes| bytes > 0));
        // Optional native smoke check on machines known to have WDDM counters.
        // The ordinary test remains portable to systems without a GPU driver.
        if std::env::var_os("TIDESTUDIO_VERIFY_WDDM").is_some() {
            let counters = snapshot[&pid];
            println!("Native live memory: {counters:?} in {:?}", start.elapsed());
            assert!(counters.vram_bytes.is_some());
            assert!(counters.shared_gpu_bytes.is_some());
            // Read the current WDDM counters only; do not launch an inference
            // process just to exercise a nonzero allocation.
            let (dedicated, shared) = gpu::memory();
            let dedicated = dedicated.expect("dedicated GPU counter available");
            let shared = shared.expect("shared GPU counter available");
            assert!(
                dedicated
                    .bytes
                    .values()
                    .any(|&bytes| bytes.is_some_and(|bytes| bytes > 0))
            );
            println!(
                "Native WDDM snapshots: {} dedicated / {} shared process entries",
                dedicated.bytes.len(),
                shared.bytes.len()
            );
        }
    }
}
