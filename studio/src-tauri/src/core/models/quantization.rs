use std::collections::BTreeMap;

// llama_ftype and ggml_type are separate numeric enums. These mappings match
// stock llama.cpp b11856; unknown fork IDs must not be decoded as stock types.
fn file_type_label(file_type: u32) -> Option<&'static str> {
    match file_type {
        0 => Some("F32"),
        1 => Some("F16"),
        2 => Some("Q4_0"),
        3 => Some("Q4_1"),
        7 => Some("Q8_0"),
        8 => Some("Q5_0"),
        9 => Some("Q5_1"),
        10 => Some("Q2_K"),
        11 => Some("Q3_K_S"),
        12 => Some("Q3_K_M"),
        13 => Some("Q3_K_L"),
        14 => Some("Q4_K_S"),
        15 => Some("Q4_K_M"),
        16 => Some("Q5_K_S"),
        17 => Some("Q5_K_M"),
        18 => Some("Q6_K"),
        19 => Some("IQ2_XXS"),
        20 => Some("IQ2_XS"),
        21 => Some("Q2_K_S"),
        22 => Some("IQ3_XS"),
        23 => Some("IQ3_XXS"),
        24 => Some("IQ1_S"),
        25 => Some("IQ4_NL"),
        26 => Some("IQ3_S"),
        27 => Some("IQ3_M"),
        28 => Some("IQ2_S"),
        29 => Some("IQ2_M"),
        30 => Some("IQ4_XS"),
        31 => Some("IQ1_M"),
        32 => Some("BF16"),
        36 => Some("TQ1_0"),
        37 => Some("TQ2_0"),
        38 => Some("MXFP4_MOE"),
        39 => Some("NVFP4"),
        40 => Some("Q1_0"),
        41 => Some("Q2_0"),
        _ => None,
    }
}

fn tensor_type_label(tensor_type: u32) -> Option<&'static str> {
    match tensor_type {
        0 => Some("F32"),
        1 => Some("F16"),
        2 => Some("Q4_0"),
        3 => Some("Q4_1"),
        6 => Some("Q5_0"),
        7 => Some("Q5_1"),
        8 => Some("Q8_0"),
        9 => Some("Q8_1"),
        10 => Some("Q2_K"),
        11 => Some("Q3_K"),
        12 => Some("Q4_K"),
        13 => Some("Q5_K"),
        14 => Some("Q6_K"),
        15 => Some("Q8_K"),
        16 => Some("IQ2_XXS"),
        17 => Some("IQ2_XS"),
        18 => Some("IQ3_XXS"),
        19 => Some("IQ1_S"),
        20 => Some("IQ4_NL"),
        21 => Some("IQ3_S"),
        22 => Some("IQ2_S"),
        23 => Some("IQ4_XS"),
        28 => Some("F64"),
        29 => Some("IQ1_M"),
        30 => Some("BF16"),
        34 => Some("TQ1_0"),
        35 => Some("TQ2_0"),
        39 => Some("MXFP4"),
        40 => Some("NVFP4"),
        41 => Some("Q1_0"),
        42 => Some("Q2_0"),
        _ => None,
    }
}

pub(super) fn inspected_quantization(
    file_type: Option<u32>,
    tensor_elements: &BTreeMap<u32, u128>,
) -> Option<String> {
    if let Some(label) = file_type.and_then(file_type_label) {
        return Some(label.to_string());
    }
    let total = tensor_elements
        .values()
        .try_fold(0_u128, |total, size| total.checked_add(*size))?;
    let (kind, largest) = tensor_elements
        .iter()
        .max_by_key(|(_, elements)| **elements)?;
    if total == 0 {
        return None;
    }
    // Weight by parameters, not the count of tensors: tiny F32 norms should not
    // outweigh the actual matrices. A tensor mix cannot identify a quantizer recipe.
    if *largest > total / 2 {
        return tensor_type_label(*kind).map(str::to_string);
    }
    if tensor_elements
        .keys()
        .all(|kind| tensor_type_label(*kind).is_some())
    {
        return Some("Mixed".to_string());
    }
    None
}

pub(crate) fn quantization_from_filename(filename: &str) -> Option<String> {
    let leaf = filename
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(filename)
        .to_ascii_uppercase();
    const LABELS: &[&str] = &[
        "MXFP4_MOE",
        "IQ2_XXS",
        "IQ3_XXS",
        "Q2_K_XL",
        "Q3_K_XL",
        "Q4_K_XL",
        "Q5_K_XL",
        "Q6_K_XL",
        "Q8_K_XL",
        "IQ2_XS",
        "IQ3_XS",
        "IQ4_NL",
        "IQ4_XS",
        "PTQ1_0",
        "Q2_K_S",
        "Q3_K_L",
        "Q3_K_M",
        "Q3_K_S",
        "Q4_K_M",
        "Q4_K_S",
        "Q5_K_M",
        "Q5_K_S",
        "IQ1_M",
        "IQ1_S",
        "IQ2_M",
        "IQ2_S",
        "IQ3_M",
        "IQ3_S",
        "MXFP4",
        "NVFP4",
        "PQ2_0",
        "TQ1_0",
        "TQ2_0",
        "BF16",
        "Q1_0",
        "Q2_0",
        "Q2_K",
        "Q3_K",
        "Q4_0",
        "Q4_1",
        "Q4_K",
        "Q5_0",
        "Q5_1",
        "Q5_K",
        "Q6_K",
        "Q8_0",
        "Q8_1",
        "Q8_K",
        "F16",
        "F32",
        "F64",
    ];
    for label in LABELS {
        for (index, _) in leaf.match_indices(label) {
            let before = &leaf[..index];
            let after = &leaf[index + label.len()..];
            let left_boundary = before
                .as_bytes()
                .last()
                .is_none_or(|byte| !byte.is_ascii_alphanumeric());
            let right_boundary = after
                .as_bytes()
                .first()
                .is_none_or(|byte| !byte.is_ascii_alphanumeric());
            if left_boundary && right_boundary {
                if before.ends_with("UD-") {
                    return Some(format!("UD-{label}"));
                }
                return Some((*label).to_string());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metadata_overrides_tensor_mix_and_filename_recipes() {
        let tensors = BTreeMap::from([(0, 770096), (2, 11906580480)]);
        assert_eq!(
            inspected_quantization(Some(2), &tensors).as_deref(),
            Some("Q4_0")
        );
        assert_eq!(
            inspected_quantization(Some(7), &BTreeMap::from([(8, 4000)])).as_deref(),
            Some("Q8_0")
        );
        assert_eq!(
            inspected_quantization(Some(32), &BTreeMap::new()).as_deref(),
            Some("BF16")
        );
    }

    #[test]
    fn tensor_inference_uses_parameter_counts_and_does_not_invent_recipes() {
        assert_eq!(
            inspected_quantization(None, &BTreeMap::from([(0, 100), (30, 10000)])).as_deref(),
            Some("BF16")
        );
        assert_eq!(
            inspected_quantization(None, &BTreeMap::from([(12, 900), (14, 100)])).as_deref(),
            Some("Q4_K")
        );
        assert_eq!(
            inspected_quantization(None, &BTreeMap::from([(12, 500), (14, 500)])).as_deref(),
            Some("Mixed")
        );
        assert_eq!(inspected_quantization(None, &BTreeMap::new()), None);
    }

    #[test]
    fn unknown_fork_ids_are_not_mapped_to_stock_labels() {
        assert_eq!(
            inspected_quantization(Some(141), &BTreeMap::from([(142, 10000), (0, 100)])),
            None
        );
        assert_eq!(
            inspected_quantization(Some(999), &BTreeMap::from([(8, 10000)])).as_deref(),
            Some("Q8_0")
        );
    }

    #[test]
    fn filename_labels_preserve_vendor_names_and_match_complete_tokens() {
        for (name, expected) in [
            ("gemma-4-12B-it-qat-UD-Q4_K_XL.gguf", "UD-Q4_K_XL"),
            ("model-UD-IQ2_XXS.gguf", "UD-IQ2_XXS"),
            ("model-BF16.gguf", "BF16"),
            ("model-F16.gguf", "F16"),
            ("model-IQ4_XS.gguf", "IQ4_XS"),
            ("model-PQ2_0.gguf", "PQ2_0"),
            ("model-Q4_K_M.gguf", "Q4_K_M"),
        ] {
            assert_eq!(quantization_from_filename(name).as_deref(), Some(expected));
        }
        assert_eq!(
            quantization_from_filename("author/BF16-repo/model.gguf"),
            None
        );
        assert_eq!(quantization_from_filename("model-Q4_0extra.gguf"), None);
    }
}
