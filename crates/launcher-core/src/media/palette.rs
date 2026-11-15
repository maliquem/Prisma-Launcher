//! Paleta de uma a três cores tirada da arte (capa ou fundo): median cut em RGB, escolha em OKLCH.

use serde::{Deserialize, Serialize};

/// Croma OKLCH mínimo para uma cor contar como "colorida".
pub const MIN_CHROMA: f32 = 0.08;
/// Lado máximo da miniatura sobre a qual as cores são agrupadas.
const SAMPLE_SIZE: u32 = 64;
/// Número máximo de grupos do median cut.
const MAX_BOXES: usize = 16;
/// Fração mínima dos pixels opacos para um grupo valer.
const MIN_POPULATION: f32 = 0.02;
/// Segunda passada, só quando a primeira não acha cor: croma e população mínimos afrouxados.
/// Abaixo deste croma a arte é cinza de verdade e fica sem paleta.
pub const RELAXED_CHROMA: f32 = 0.03;
pub const RELAXED_POPULATION: f32 = 0.005;
/// Separação mínima de matiz, em graus, entre as cores escolhidas.
const MIN_HUE_GAP: f32 = 30.0;
/// Pixels com alfa abaixo disto são ignorados.
const MIN_ALPHA: u8 = 128;

/// Cores em `#rrggbb` minúsculo: primária e, se houver, secundária e terciária (1 a 3 itens).
/// As que faltam vêm da paleta da usuária, no frontend.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Palette(pub Vec<String>);

/// Extrai a paleta de uma imagem codificada. `None` se a imagem não abre ou não tem nenhuma cor.
pub fn extract(bytes: &[u8]) -> Option<Palette> {
    let img = image::load_from_memory(bytes).ok()?;
    let rgba = img.thumbnail(SAMPLE_SIZE, SAMPLE_SIZE).to_rgba8();
    let pixels: Vec<[u8; 3]> = rgba
        .pixels()
        .filter(|p| p.0[3] >= MIN_ALPHA)
        .map(|p| [p.0[0], p.0[1], p.0[2]])
        .collect();
    if pixels.is_empty() {
        return None;
    }
    let total = pixels.len() as f32;

    // (população, cor média, croma, matiz) de cada grupo, do mais populoso ao menos.
    let mut groups: Vec<(f32, [u8; 3], f32, f32)> = median_cut(pixels)
        .into_iter()
        .map(|b| {
            let mean = mean(&b);
            let (chroma, hue) = oklch(mean);
            (b.len() as f32 / total, mean, chroma, hue)
        })
        .collect();
    groups.sort_by(|a, b| b.0.total_cmp(&a.0));

    let mut picked = pick(&groups, MIN_CHROMA, MIN_POPULATION);
    if picked.is_empty() {
        picked = pick(&groups, RELAXED_CHROMA, RELAXED_POPULATION);
    }
    if picked.is_empty() {
        return None;
    }
    let hex = |&([r, g, b], _): &([u8; 3], f32)| format!("#{r:02x}{g:02x}{b:02x}");
    Some(Palette(picked.iter().map(hex).collect()))
}

/// Até três cores dos grupos que passam nos limites, com matizes separados por `MIN_HUE_GAP`.
fn pick(
    groups: &[(f32, [u8; 3], f32, f32)],
    min_chroma: f32,
    min_population: f32,
) -> Vec<([u8; 3], f32)> {
    let mut picked: Vec<([u8; 3], f32)> = Vec::new();
    for &(population, color, chroma, hue) in groups {
        if chroma < min_chroma || population < min_population {
            continue;
        }
        if picked
            .iter()
            .all(|&(_, h)| hue_distance(hue, h) >= MIN_HUE_GAP)
        {
            picked.push((color, hue));
            if picked.len() == 3 {
                break;
            }
        }
    }
    picked
}

/// Divide repetidamente o grupo de maior amplitude num canal, na mediana, até `MAX_BOXES`.
fn median_cut(pixels: Vec<[u8; 3]>) -> Vec<Vec<[u8; 3]>> {
    let mut boxes = vec![pixels];
    while boxes.len() < MAX_BOXES {
        let widest = boxes
            .iter()
            .enumerate()
            .filter(|(_, b)| b.len() > 1)
            .map(|(i, b)| (i, widest_channel(b)))
            .filter(|&(_, (_, range))| range > 0)
            .max_by_key(|&(_, (_, range))| range);
        let Some((index, (channel, _))) = widest else {
            break;
        };
        let mut b = boxes.swap_remove(index);
        b.sort_unstable_by_key(|p| p[channel]);
        let upper = b.split_off(split_index(&b, channel));
        boxes.push(b);
        boxes.push(upper);
    }
    boxes
}

/// Ponto de corte mais próximo da mediana que não separa valores iguais do canal, para que uma
/// cor uniforme não seja partilhada entre dois grupos. Exige amplitude > 0 no canal.
fn split_index(sorted: &[[u8; 3]], channel: usize) -> usize {
    let mid = sorted.len() / 2;
    (1..sorted.len())
        .filter(|&i| sorted[i][channel] != sorted[i - 1][channel])
        .min_by_key(|&i| i.abs_diff(mid))
        .unwrap_or(mid)
}

/// Canal com a maior amplitude no grupo, e essa amplitude.
fn widest_channel(pixels: &[[u8; 3]]) -> (usize, u8) {
    (0..3)
        .map(|c| {
            let min = pixels.iter().map(|p| p[c]).min().unwrap_or(0);
            let max = pixels.iter().map(|p| p[c]).max().unwrap_or(0);
            (c, max - min)
        })
        .max_by_key(|&(_, range)| range)
        .unwrap_or((0, 0))
}

fn mean(pixels: &[[u8; 3]]) -> [u8; 3] {
    let n = pixels.len() as u64;
    let sum = |c: usize| pixels.iter().map(|p| u64::from(p[c])).sum::<u64>();
    // Arredonda para o inteiro mais próximo; a média de u8 cabe em u8.
    [0, 1, 2].map(|c| ((sum(c) + n / 2) / n) as u8)
}

fn srgb_to_linear(v: u8) -> f32 {
    let c = f32::from(v) / 255.0;
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// Croma e matiz (graus, 0..360) OKLCH de uma cor sRGB.
fn oklch([r, g, b]: [u8; 3]) -> (f32, f32) {
    let (r, g, b) = (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b));
    let l = (0.412_221_47 * r + 0.536_332_55 * g + 0.051_445_995 * b).cbrt();
    let m = (0.211_903_5 * r + 0.680_699_5 * g + 0.107_396_96 * b).cbrt();
    let s = (0.088_302_46 * r + 0.281_718_85 * g + 0.629_978_7 * b).cbrt();
    let a = 1.977_998_5 * l - 2.428_592_2 * m + 0.450_593_7 * s;
    let b = 0.025_904_037 * l + 0.782_771_8 * m - 0.808_675_77 * s;
    (a.hypot(b), b.atan2(a).to_degrees().rem_euclid(360.0))
}

/// Menor distância angular entre dois matizes, em graus.
fn hue_distance(a: f32, b: f32) -> f32 {
    let d = (a - b).abs();
    d.min(360.0 - d)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, Rgba, RgbaImage};
    use std::io::Cursor;

    fn png(img: &RgbaImage) -> Vec<u8> {
        let mut out = Vec::new();
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .unwrap();
        out
    }

    /// Imagem 64x64 em faixas horizontais; cada faixa é (cor, fração em %).
    fn bands(bands: &[([u8; 4], u32)]) -> Vec<u8> {
        let mut img = RgbaImage::new(64, 64);
        let mut y = 0;
        for &(c, pct) in bands {
            let rows = 64 * pct / 100;
            for yy in y..(y + rows).min(64) {
                for x in 0..64 {
                    img.put_pixel(x, yy, Rgba(c));
                }
            }
            y += rows;
        }
        png(&img)
    }

    fn rgb(hex: &str) -> [i32; 3] {
        let v = u32::from_str_radix(&hex[1..], 16).unwrap();
        [
            (v >> 16) as i32 & 255,
            (v >> 8) as i32 & 255,
            v as i32 & 255,
        ]
    }

    fn assert_close(got: &str, want: [u8; 3]) {
        let g = rgb(got);
        for i in 0..3 {
            assert!(
                (g[i] - i32::from(want[i])).abs() <= 12,
                "{got} longe de {want:?}"
            );
        }
    }

    const RED: [u8; 4] = [0xe0, 0x40, 0x20, 255];
    const TEAL: [u8; 4] = [0x20, 0xa0, 0x90, 255];
    const GOLD: [u8; 4] = [0xf0, 0xc0, 0x40, 255];

    #[test]
    fn three_strong_colors() {
        let p = extract(&bands(&[(RED, 50), (TEAL, 30), (GOLD, 20)])).unwrap();
        assert_close(&p.0[0], [0xe0, 0x40, 0x20]);
        assert_close(&p.0[1], [0x20, 0xa0, 0x90]);
        assert_close(&p.0[2], [0xf0, 0xc0, 0x40]);
        assert!(p.0.iter().all(|c| c.len() == 7 && c == &c.to_lowercase()));
    }

    #[test]
    fn grayscale_is_none() {
        let mut img = RgbaImage::new(64, 64);
        for (x, _, p) in img.enumerate_pixels_mut() {
            let v = (x * 255 / 63) as u8;
            *p = Rgba([v, v, v, 255]);
        }
        assert_eq!(extract(&png(&img)), None);
    }

    #[test]
    fn two_strong_colors_make_a_palette() {
        let blue = [0x20, 0x40, 0xe0, 255];
        let gray = [0x80, 0x80, 0x80, 255];
        let p = extract(&bands(&[(RED, 50), (blue, 30), (gray, 20)])).unwrap();
        assert_eq!(p.0.len(), 2);
        assert_close(&p.0[0], [0xe0, 0x40, 0x20]);
        assert_close(&p.0[1], [0x20, 0x40, 0xe0]);
    }

    #[test]
    fn one_color_makes_a_palette() {
        let gray = [0x80, 0x80, 0x80, 255];
        let p = extract(&bands(&[(RED, 50), (gray, 50)])).unwrap();
        assert_eq!(p.0.len(), 1);
        assert_close(&p.0[0], [0xe0, 0x40, 0x20]);
    }

    #[test]
    fn gold_on_black_keeps_the_gold() {
        // Capa escura com um só matiz (dourado sobre preto, como a do Elden Ring).
        let black = [0x08, 0x08, 0x0a, 255];
        let p = extract(&bands(&[(black, 80), (GOLD, 20)])).unwrap();
        assert_eq!(p.0.len(), 1);
        assert_close(&p.0[0], [0xf0, 0xc0, 0x40]);
    }

    #[test]
    fn three_colors_still_three() {
        let p = extract(&bands(&[(RED, 50), (TEAL, 30), (GOLD, 20)])).unwrap();
        assert_eq!(p.0.len(), 3);
    }

    #[test]
    fn low_chroma_background_uses_second_pass() {
        // Fundo escuro e pouco saturado: nada passa na primeira passada; a segunda acha o azul.
        let dark = [0x20, 0x26, 0x2c, 255];
        let slate = [0x5a, 0x6f, 0x86, 255];
        let p = extract(&bands(&[(dark, 90), (slate, 10)])).unwrap();
        assert_close(&p.0[0], [0x5a, 0x6f, 0x86]);
        assert!(oklch([0x5a, 0x6f, 0x86]).0 >= RELAXED_CHROMA);
        assert!(RELAXED_POPULATION < MIN_POPULATION && RELAXED_CHROMA < MIN_CHROMA);
    }

    #[test]
    fn palette_json_accepts_old_rows() {
        let three: Palette = serde_json::from_str(r##"["#a","#b","#c"]"##).unwrap();
        assert_eq!(three.0.len(), 3);
        let two: Palette = serde_json::from_str(r##"["#a","#b"]"##).unwrap();
        assert_eq!(two.0, vec!["#a".to_string(), "#b".to_string()]);
        let one: Palette = serde_json::from_str(r##"["#a"]"##).unwrap();
        assert_eq!(one.0, vec!["#a".to_string()]);
    }

    #[test]
    fn near_hues_merge() {
        let red2 = [0xe0, 0x50, 0x30, 255];
        let blue = [0x20, 0x40, 0xe0, 255];
        let p = extract(&bands(&[(RED, 40), (red2, 30), (blue, 30)])).unwrap();
        assert_eq!(p.0.len(), 2, "matizes próximos viram uma só cor");
    }

    #[test]
    fn transparent_pixels_ignored() {
        let clear = [0, 0, 0, 0];
        let p = extract(&bands(&[(clear, 70), (RED, 15), (TEAL, 9), (GOLD, 6)])).unwrap();
        assert_close(&p.0[0], [0xe0, 0x40, 0x20]);
        assert_close(&p.0[1], [0x20, 0xa0, 0x90]);
        assert_close(&p.0[2], [0xf0, 0xc0, 0x40]);
    }

    #[test]
    fn tiny_and_garbage() {
        let one = RgbaImage::from_pixel(1, 1, Rgba(RED));
        assert_eq!(extract(&png(&one)).unwrap().0.len(), 1);
        assert_eq!(extract(b"not an image"), None);
    }

    #[test]
    fn small_groups_dropped() {
        // O terceiro matiz existe, mas com ~1% dos pixels: a paleta fica com duas cores.
        let blue = [0x20, 0x40, 0xe0, 255];
        let mut img = RgbaImage::from_pixel(64, 64, Rgba(RED));
        for y in 32..64 {
            for x in 0..64 {
                img.put_pixel(x, y, Rgba(blue));
            }
        }
        for x in 0..40 {
            img.put_pixel(x, 0, Rgba(GOLD));
        }
        assert_eq!(extract(&png(&img)).unwrap().0.len(), 2);
    }
}
