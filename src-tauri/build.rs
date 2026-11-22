fn main() {
    // `pcgw`: o único comando que a página do PCGamingWiki pode chamar (capabilities/pcgw.json).
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .plugin("pcgw", tauri_build::InlinedPlugin::new().commands(&["reply"])),
    )
    .expect("failed to run tauri-build");
}
