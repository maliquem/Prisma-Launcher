use std::fs::File;
use std::path::Path;
use std::time::{Duration, Instant, SystemTime};

use super::mp4::duration_secs;
use super::scan::{FileEntry, game_bar_dir, list_dir, steam_dir, within_sessions};
use super::*;
use crate::library::{Db, Sessions};
use crate::sys::registry::{FakeRegistry, Hive};

fn touch(dir: &Path, name: &str, mtime: i64) -> PathBuf {
    let p = dir.join(name);
    let f = File::create(&p).unwrap();
    f.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(mtime as u64))
        .unwrap();
    p
}

fn entry(name: &str, modified: i64) -> FileEntry {
    FileEntry {
        path: name.into(),
        modified,
        size: 1,
    }
}

#[test]
fn list_dir_filters_extensions_and_skips_subdirs() {
    let d = tempfile::tempdir().unwrap();
    touch(d.path(), "a.png", 10);
    touch(d.path(), "B.JPG", 20);
    touch(d.path(), "c.jpeg", 30);
    touch(d.path(), "d.jxr", 40);
    touch(d.path(), "e.webp", 50);
    touch(d.path(), "f.mp4", 60);
    touch(d.path(), "g.txt", 70);
    touch(d.path(), "semext", 80);
    std::fs::create_dir(d.path().join("sub.png")).unwrap();
    touch(&d.path().join("sub.png"), "inside.png", 90);
    let mut got = list_dir(d.path());
    got.sort_by_key(|e| e.modified);
    let names: Vec<_> = got
        .iter()
        .map(|e| e.path.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    assert_eq!(
        names,
        ["a.png", "B.JPG", "c.jpeg", "d.jxr", "e.webp", "f.mp4"]
    );
    assert_eq!(got[0].modified, 10);
}

#[test]
fn missing_dir_is_empty() {
    let d = tempfile::tempdir().unwrap();
    assert!(list_dir(&d.path().join("nao-existe")).is_empty());
}

#[test]
fn within_sessions_includes_slack_edges() {
    let files = vec![
        entry("antes_fora", 939),
        entry("borda_ini", 940),
        entry("borda_fim", 1160),
        entry("depois_fora", 1161),
    ];
    let got = within_sessions(files, &[(1000, 1100)]);
    let names: Vec<_> = got.iter().map(|e| e.path.to_str().unwrap()).collect();
    assert_eq!(names, ["borda_ini", "borda_fim"]);
}

#[test]
fn within_sessions_without_windows_is_empty() {
    assert!(within_sessions(vec![entry("x", 5)], &[]).is_empty());
}

#[test]
fn open_session_uses_now() {
    let db = Db::open_in_memory().unwrap();
    db.with(|c| {
        c.execute(
            "INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at)
             VALUES (1, 'manual', 'x', 'G', 'C:/G', '{}', 1)",
            [],
        )
    })
    .unwrap();
    let closed = Sessions::open(&db, 1, 100).unwrap();
    Sessions::close(&db, closed, 200).unwrap();
    Sessions::open(&db, 1, 500).unwrap();
    let mut w = Sessions::windows(&db, 1, 900).unwrap();
    w.sort();
    assert_eq!(w, vec![(100, 200), (500, 900)]);
    assert!(Sessions::windows(&db, 2, 900).unwrap().is_empty());
}

#[test]
fn merge_orders_player_newest_first_then_official() {
    let player = vec![
        (CaptureOrigin::Steam, entry("velha.png", 10)),
        (CaptureOrigin::GameBar, entry("nova.mp4", 30)),
        (CaptureOrigin::Prisma, entry("meio.jpg", 20)),
    ];
    let shot = |p: &str, ord: i64| OfficialShot {
        provider: p.into(),
        ord,
        url: format!("https://x/{p}/{ord}"),
        path: Some(format!("{p}{ord}.jpg").into()),
        thumb_path: None,
    };
    let official = vec![shot("steam", 2), shot("igdb", 5), shot("steam", 1)];
    let got = merge(player, official);
    let order: Vec<_> = got
        .iter()
        .map(|c| c.path.as_ref().unwrap().to_string_lossy().into_owned())
        .collect();
    assert_eq!(
        order,
        [
            "nova.mp4",
            "meio.jpg",
            "velha.png",
            "igdb5.jpg",
            "steam1.jpg",
            "steam2.jpg"
        ]
    );
    assert_eq!(got[0].kind, CaptureKind::Video);
    assert_eq!(got[0].origin, CaptureOrigin::GameBar);
    assert_eq!(got[0].taken_at, Some(30));
    assert_eq!(got[0].duration_secs, None);
    assert_eq!(got[1].kind, CaptureKind::Image);
    let off = &got[3];
    assert_eq!(off.origin, CaptureOrigin::Official);
    assert_eq!(off.kind, CaptureKind::Image);
    assert_eq!(off.url.as_deref(), Some("https://x/igdb/5"));
    assert_eq!(off.taken_at, None);
}

#[test]
fn official_without_download_keeps_url_only() {
    let got = merge(
        vec![],
        vec![OfficialShot {
            provider: "steam".into(),
            ord: 0,
            url: "u".into(),
            path: None,
            thumb_path: Some("t.jpg".into()),
        }],
    );
    assert_eq!(got[0].path, None);
    assert_eq!(got[0].thumb_path, Some("t.jpg".into()));
}

fn mp4_with_mvhd(version: u8, timescale: u32, duration: u64) -> Vec<u8> {
    let mut mvhd = vec![version, 0, 0, 0];
    if version == 1 {
        mvhd.extend([0u8; 16]);
        mvhd.extend(timescale.to_be_bytes());
        mvhd.extend(duration.to_be_bytes());
    } else {
        mvhd.extend([0u8; 8]);
        mvhd.extend(timescale.to_be_bytes());
        mvhd.extend((duration as u32).to_be_bytes());
    }
    mvhd.extend([0u8; 80]);
    let boxed = |kind: &[u8; 4], body: &[u8]| {
        let mut b = ((body.len() + 8) as u32).to_be_bytes().to_vec();
        b.extend(kind);
        b.extend(body);
        b
    };
    let mut out = boxed(b"ftyp", b"isom\0\0\0\0isom");
    out.extend(boxed(b"free", &[0u8; 100]));
    out.extend(boxed(b"moov", &boxed(b"mvhd", &mvhd)));
    out
}

#[test]
fn video_kind_and_duration() {
    let d = tempfile::tempdir().unwrap();
    let v0 = d.path().join("v0.mp4");
    std::fs::write(&v0, mp4_with_mvhd(0, 1000, 90_500)).unwrap();
    assert_eq!(duration_secs(&v0), Some(90));
    let v1 = d.path().join("v1.mp4");
    std::fs::write(&v1, mp4_with_mvhd(1, 600, 600 * 125)).unwrap();
    assert_eq!(duration_secs(&v1), Some(125));
    let bytes = mp4_with_mvhd(0, 1000, 90_500);
    let cut = d.path().join("cut.mp4");
    std::fs::write(&cut, &bytes[..bytes.len() - 60]).unwrap();
    assert_eq!(duration_secs(&cut), None);
    let junk = d.path().join("junk.mp4");
    std::fs::write(&junk, b"nada de mp4 aqui").unwrap();
    assert_eq!(duration_secs(&junk), None);
    assert_eq!(duration_secs(&d.path().join("falta.mp4")), None);
    let zero = d.path().join("zero.mp4");
    std::fs::write(&zero, mp4_with_mvhd(0, 0, 10)).unwrap();
    assert_eq!(duration_secs(&zero), None);
}

#[test]
fn two_thousand_files_listed_fast() {
    let d = tempfile::tempdir().unwrap();
    for i in 0..2000 {
        File::create(d.path().join(format!("{i}.png"))).unwrap();
    }
    let t = Instant::now();
    assert_eq!(list_dir(d.path()).len(), 2000);
    assert!(t.elapsed() < Duration::from_secs(2));
}

#[test]
fn steam_dir_layout() {
    let p = steam_dir(Path::new("C:/Steam"), 42, "730");
    assert_eq!(
        p,
        Path::new("C:/Steam/userdata/42/760/remote/730/screenshots")
    );
}

#[test]
fn game_bar_dir_from_registry_then_videos() {
    const KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR";
    let reg = FakeRegistry::default().with(Hive::CurrentUser, KEY, "AppCaptureFolder", "D:\\Caps");
    assert_eq!(
        game_bar_dir(&reg, Some(Path::new("C:/Videos"))),
        Some(PathBuf::from("D:\\Caps"))
    );
    let empty = FakeRegistry::default();
    assert_eq!(
        game_bar_dir(&empty, Some(Path::new("C:/Videos"))),
        Some(Path::new("C:/Videos").join("Captures"))
    );
    assert_eq!(game_bar_dir(&empty, None), None);
    let blank = FakeRegistry::default().with(Hive::CurrentUser, KEY, "AppCaptureFolder", "  ");
    assert_eq!(game_bar_dir(&blank, None), None);
}

#[test]
fn expand_vars_replaces_known_and_keeps_unknown() {
    use super::scan::expand_vars;
    let look = |n: &str| {
        n.eq_ignore_ascii_case("USERPROFILE")
            .then(|| "C:\\U".to_string())
    };
    assert_eq!(expand_vars("%userprofile%\\Videos", &look), "C:\\U\\Videos");
    assert_eq!(expand_vars("%NOPE%\\x", &look), "%NOPE%\\x");
    assert_eq!(expand_vars("100%", &look), "100%");
}

fn boxed(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut b = ((body.len() + 8) as u32).to_be_bytes().to_vec();
    b.extend(kind);
    b.extend(body);
    b
}

#[test]
fn huge_largesize_box_is_none_without_panic() {
    let d = tempfile::tempdir().unwrap();
    let mut bytes = boxed(b"ftyp", b"isom\0\0\0\0isom");
    bytes.extend(1u32.to_be_bytes());
    bytes.extend(b"free");
    bytes.extend(u64::MAX.to_be_bytes());
    let p = d.path().join("huge.mp4");
    std::fs::write(&p, bytes).unwrap();
    assert_eq!(duration_secs(&p), None);
}

#[test]
fn moov_after_large_skipped_box() {
    use std::io::{Seek, SeekFrom, Write};
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("big.mp4");
    let full = mp4_with_mvhd(0, 1000, 90_500);
    let moov_at = full.len() - (8 + 8 + 4 + 8 + 4 + 4 + 80);
    let mut f = File::create(&p).unwrap();
    f.write_all(&boxed(b"ftyp", b"isom\0\0\0\0isom")).unwrap();
    // Maior que MAX_READ (4 MiB): o leitor precisa pular a caixa, não lê-la.
    let mdat_size: u64 = 5 * 1024 * 1024;
    f.write_all(&1u32.to_be_bytes()).unwrap();
    f.write_all(b"mdat").unwrap();
    f.write_all(&(mdat_size + 16).to_be_bytes()).unwrap();
    f.seek(SeekFrom::Current(mdat_size as i64)).unwrap();
    f.write_all(&full[moov_at..]).unwrap();
    drop(f);
    assert_eq!(duration_secs(&p), Some(90));
}

#[test]
fn size_zero_box_runs_to_end_of_file() {
    let d = tempfile::tempdir().unwrap();
    let mut bytes = boxed(b"ftyp", b"isom\0\0\0\0isom");
    bytes.extend(0u32.to_be_bytes());
    bytes.extend(b"mdat");
    bytes.extend([0u8; 50]);
    let p = d.path().join("zero.mp4");
    std::fs::write(&p, bytes).unwrap();
    assert_eq!(duration_secs(&p), None);
}

#[test]
fn game_name_becomes_a_valid_windows_folder() {
    use super::folders::safe_name;
    assert_eq!(safe_name("Halo: Reach"), "Halo - Reach");
    assert_eq!(safe_name("Halo : Reach"), "Halo - Reach");
    assert_eq!(safe_name("A<B>C\"D/E\u{5c}F|G?H*I\tJ"), "A B C D E F G H I J");
    assert_eq!(safe_name("Fez. . "), "Fez");
    assert_eq!(safe_name("CON"), "_CON");
    assert_eq!(safe_name("nul.txt"), "_nul.txt");
    assert_eq!(safe_name("com1 "), "_com1");
    assert_eq!(safe_name("LPT³"), "_LPT³");
    assert_eq!(safe_name("CONTROL"), "CONTROL");
    assert_eq!(safe_name("Command"), "Command");
    assert_eq!(safe_name(".."), "_");
    assert_eq!(safe_name("???"), "_");
    // O corte em 100 letras não deixa ponto nem espaço no fim.
    assert_eq!(safe_name(&format!("{} b", "a".repeat(99))), "a".repeat(99));
}

#[test]
fn subfolder_names_per_language() {
    use super::folders::subfolders;
    assert_eq!(subfolders(true), &["Fotos", "Vídeos"]);
    assert_eq!(subfolders(false), &["Screenshots", "Videos"]);
}

#[test]
fn file_away_moves_only_prisma_files_and_never_overwrites() {
    use super::folders::{file_away, list};
    let dir = tempfile::tempdir().unwrap();
    let d = dir.path();
    let shot = touch(d, "Prisma_a.png", 1);
    let other = touch(d, "foto.png", 1);
    let text = touch(d, "Prisma_a.txt", 1);
    assert!(file_away(&shot, "Jogo", true));
    assert!(d.join("Jogo").join("Fotos").join("Prisma_a.png").is_file());
    assert!(!file_away(&other, "Jogo", true) && other.is_file());
    assert!(!file_away(&text, "Jogo", true) && text.is_file());

    // Já existe no destino: o solto fica, o guardado não muda.
    let again = d.join("Prisma_a.png");
    std::fs::write(&again, b"novo").unwrap();
    assert!(!file_away(&again, "Jogo", true));
    assert_eq!(std::fs::read(d.join("Jogo").join("Fotos").join("Prisma_a.png")).unwrap(), b"");
    assert_eq!(std::fs::read(&again).unwrap(), b"novo");

    // A listagem acha soltas e guardadas, nos dois idiomas, e só nas pastas do esquema.
    for sub in ["Vídeos", "Screenshots", "Videos", "Outra"] {
        std::fs::create_dir_all(d.join("Jogo").join(sub)).unwrap();
        touch(&d.join("Jogo").join(sub), &format!("{sub}.png"), 1);
    }
    let mut found: Vec<String> = list(d)
        .into_iter()
        .map(|f| f.path.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    found.sort();
    assert_eq!(
        found,
        ["Prisma_a.png", "Prisma_a.png", "Screenshots.png", "Videos.png", "Vídeos.png", "foto.png"]
    );
}
