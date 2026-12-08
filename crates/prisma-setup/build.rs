use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn main() {
    println!("cargo:rerun-if-env-changed=PRISMA_SETUP_PAYLOAD");
    println!("cargo:rerun-if-env-changed=PRISMA_SETUP_VERSION");
    println!("cargo:rerun-if-changed=../../src-tauri/icons/icon.ico");
    println!("cargo:rerun-if-changed=../../src-tauri/Cargo.toml");

    let out_dir = PathBuf::from(env::var_os("OUT_DIR").expect("OUT_DIR not set"));
    let manifest_dir = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR not set"));

    prepare_payload(&out_dir);
    resolve_version(&manifest_dir);

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        embed_icon(&manifest_dir, &out_dir);
    }
}

fn prepare_payload(out_dir: &Path) {
    let dst = out_dir.join("payload.zip");
    if let Some(src_var) = env::var_os("PRISMA_SETUP_PAYLOAD")
        && !src_var.is_empty()
    {
        let src = PathBuf::from(&src_var);
        let size = fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
        assert!(
            src.is_file() && size > 0,
            "PRISMA_SETUP_PAYLOAD points to missing or empty file: {}",
            src.display()
        );
        println!("cargo:rerun-if-changed={}", src.display());
        fs::copy(&src, &dst).expect("failed to copy PRISMA_SETUP_PAYLOAD into OUT_DIR/payload.zip");
        return;
    }
    // Empty placeholder so `cargo check` and `cargo test` work without a prebuilt release zip.
    fs::write(&dst, b"").expect("failed to write empty OUT_DIR/payload.zip");
}

fn resolve_version(manifest_dir: &Path) {
    let version = env::var("PRISMA_SETUP_VERSION")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .or_else(|| read_tauri_version(&manifest_dir.join("../../src-tauri/Cargo.toml")))
        .unwrap_or_else(|| env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "0.0.0".to_string()));
    println!("cargo:rustc-env=PRISMA_SETUP_RESOLVED_VERSION={}", version.trim());
}

fn read_tauri_version(path: &Path) -> Option<String> {
    let content = fs::read_to_string(path).ok()?;
    let mut in_package = false;
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_package = trimmed == "[package]";
            continue;
        }
        if in_package && let Some(rest) = trimmed.strip_prefix("version") {
            let rest = rest.trim_start().strip_prefix('=')?.trim();
            if let Some(v) = rest.strip_prefix('"').and_then(|s| s.split('"').next()) {
                return Some(v.to_string());
            }
        }
    }
    None
}

fn embed_icon(manifest_dir: &Path, out_dir: &Path) {
    let icon = manifest_dir.join("../../src-tauri/icons/icon.ico");
    if !icon.is_file() {
        return;
    }
    let icon_path = icon.canonicalize().unwrap_or(icon);
    // Strip extended-length prefix (\\?\) because rc.exe does not accept it.
    let raw = icon_path.to_string_lossy();
    let cleaned = raw.strip_prefix(r"\\?\").unwrap_or(&raw).replace('\\', "/");
    let rc_path = out_dir.join("prisma-setup-icon.rc");
    fs::write(&rc_path, format!("1 ICON \"{cleaned}\"\n")).expect("failed to write icon .rc");
    embed_resource::compile(&rc_path, embed_resource::NONE)
        .manifest_optional()
        .expect("failed to compile Windows icon resource");
}
