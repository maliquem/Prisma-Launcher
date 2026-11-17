use std::io;

use crate::sources::LaunchSpec;
use crate::sys::shell::Shell;

pub fn start(shell: &dyn Shell, launch: &LaunchSpec) -> io::Result<()> {
    match launch {
        LaunchSpec::Uri { uri } => shell.open_uri(uri),
        LaunchSpec::Exe {
            path,
            args,
            workdir,
        } => shell.spawn(path, args, workdir.as_deref()),
        // O núcleo troca pelo exe do emulador antes; chegar aqui é erro de quem chamou.
        LaunchSpec::Emulator { .. } => Err(io::Error::other("no_emulator")),
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::sys::shell::{RecordingShell, ShellCall};

    #[test]
    fn start_opens_uri_or_spawns_exe() {
        let shell = RecordingShell::new();
        start(
            &shell,
            &LaunchSpec::Uri {
                uri: "steam://rungameid/1145360".into(),
            },
        )
        .unwrap();
        start(
            &shell,
            &LaunchSpec::Exe {
                path: PathBuf::from(r"C:\GOG\Witcher\witcher3.exe"),
                args: vec!["-windowed".into()],
                workdir: Some(PathBuf::from(r"C:\GOG\Witcher")),
            },
        )
        .unwrap();
        assert_eq!(
            shell.calls(),
            vec![
                ShellCall::Uri("steam://rungameid/1145360".into()),
                ShellCall::Spawn {
                    exe: PathBuf::from(r"C:\GOG\Witcher\witcher3.exe"),
                    args: vec!["-windowed".into()],
                    workdir: Some(PathBuf::from(r"C:\GOG\Witcher")),
                },
            ]
        );
    }
}
