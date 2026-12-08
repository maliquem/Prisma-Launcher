//! Leitor de KeyValues binário da Steam (`appcache\stats\*.bin`).
//! Só lê: nunca indexa além do fim e nunca aloca a partir de um tamanho declarado.

/// Aninhamento máximo de mapas abaixo da raiz.
const MAX_DEPTH: usize = 64;

const T_MAP: u8 = 0x00;
const T_STR: u8 = 0x01;
const T_INT: u8 = 0x02;
const T_FLOAT: u8 = 0x03;
const T_PTR: u8 = 0x04;
const T_WSTR: u8 = 0x05;
const T_COLOR: u8 = 0x06;
const T_UINT64: u8 = 0x07;
const T_END: u8 = 0x08;
const T_INT64: u8 = 0x0A;
const T_END_ALT: u8 = 0x0B;

#[derive(Clone, Debug, PartialEq)]
pub enum Kv {
    Map(Vec<(String, Kv)>),
    Str(String),
    Int(i64),
    Float(f32),
    UInt64(u64),
}

#[derive(Debug, thiserror::Error)]
pub enum KvError {
    #[error("truncated at {0}")]
    Truncated(usize),
    #[error("unknown type {0:#x} at {1}")]
    UnknownType(u8, usize),
    #[error("too deep")]
    TooDeep,
    #[error("invalid string index {0}")]
    InvalidStringIndex(u32),
}

impl Kv {
    /// Filho direto de um mapa, sem diferenciar maiúsculas de minúsculas.
    pub fn get(&self, key: &str) -> Option<&Kv> {
        self.entries()
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(key))
            .map(|(_, v)| v)
    }

    /// Desce por uma sequência de chaves.
    pub fn path(&self, keys: &[&str]) -> Option<&Kv> {
        keys.iter().try_fold(self, |node, key| node.get(key))
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Kv::Str(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_i64(&self) -> Option<i64> {
        match self {
            Kv::Int(n) => Some(*n),
            _ => None,
        }
    }

    /// Os pares de um mapa; vazio para qualquer outro valor.
    pub fn entries(&self) -> &[(String, Kv)] {
        match self {
            Kv::Map(entries) => entries,
            _ => &[],
        }
    }
}

struct Cursor<'a> {
    bytes: &'a [u8],
    pos: usize,
    strings: Option<&'a [String]>,
}

impl<'a> Cursor<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], KvError> {
        let end = self
            .pos
            .checked_add(n)
            .filter(|&e| e <= self.bytes.len())
            .ok_or(KvError::Truncated(self.pos))?;
        let slice = &self.bytes[self.pos..end];
        self.pos = end;
        Ok(slice)
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], KvError> {
        let mut out = [0u8; N];
        out.copy_from_slice(self.take(N)?);
        Ok(out)
    }

    fn cstr(&mut self) -> Result<String, KvError> {
        let rest = &self.bytes[self.pos..];
        let len = rest
            .iter()
            .position(|&b| b == 0)
            .ok_or(KvError::Truncated(self.bytes.len()))?;
        let s = String::from_utf8_lossy(&rest[..len]).into_owned();
        self.pos += len + 1;
        Ok(s)
    }

    fn wstr(&mut self) -> Result<String, KvError> {
        let mut units = Vec::new();
        loop {
            let unit = u16::from_le_bytes(self.array::<2>()?);
            if unit == 0 {
                return Ok(String::from_utf16_lossy(&units));
            }
            units.push(unit);
        }
    }

    fn key(&mut self) -> Result<String, KvError> {
        if let Some(table) = self.strings {
            let idx = u32::from_le_bytes(self.array::<4>()?);
            return table
                .get(idx as usize)
                .cloned()
                .ok_or(KvError::InvalidStringIndex(idx));
        }
        self.cstr()
    }

    /// Lê pares até o marcador de fim. Na raiz, o fim do arquivo também encerra o mapa.
    fn map(&mut self, depth: usize) -> Result<Vec<(String, Kv)>, KvError> {
        let mut entries = Vec::new();
        loop {
            if depth == 0 && self.pos == self.bytes.len() {
                return Ok(entries);
            }
            let at = self.pos;
            let ty = self.array::<1>()?[0];
            if ty == T_END || ty == T_END_ALT {
                return Ok(entries);
            }
            let key = self.key()?;
            let value = match ty {
                T_MAP => {
                    if depth >= MAX_DEPTH {
                        return Err(KvError::TooDeep);
                    }
                    Kv::Map(self.map(depth + 1)?)
                }
                T_STR => Kv::Str(self.cstr()?),
                T_WSTR => Kv::Str(self.wstr()?),
                T_INT | T_PTR | T_COLOR => Kv::Int(i32::from_le_bytes(self.array()?).into()),
                T_FLOAT => Kv::Float(f32::from_le_bytes(self.array()?)),
                T_UINT64 => Kv::UInt64(u64::from_le_bytes(self.array()?)),
                T_INT64 => Kv::Int(i64::from_le_bytes(self.array()?)),
                other => return Err(KvError::UnknownType(other, at)),
            };
            entries.push((key, value));
        }
    }
}

/// Lê um arquivo inteiro; a raiz volta como `Kv::Map`.
pub fn parse(bytes: &[u8]) -> Result<Kv, KvError> {
    parse_with_strings(bytes, None)
}

/// Como `parse`, mas quando `strings` é `Some`, chaves de mapa são índices `u32` na tabela
/// (`appinfo.vdf` v29); valores string continuam terminados em nulo no fluxo.
pub fn parse_with_strings(bytes: &[u8], strings: Option<&[String]>) -> Result<Kv, KvError> {
    let mut cursor = Cursor {
        bytes,
        pos: 0,
        strings,
    };
    Ok(Kv::Map(cursor.map(0)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Valor de fixture para o escritor `kv`.
    enum V<'a> {
        Map(Vec<(&'a str, V<'a>)>),
        Str(&'a str),
        Wide(&'a str),
        Int(i32),
        Float(f32),
        Ptr(i32),
        Color(i32),
        U64(u64),
        I64(i64),
    }

    fn write(entries: &[(&str, V)], out: &mut Vec<u8>) {
        for (key, v) in entries {
            let ty = match v {
                V::Map(_) => 0x00,
                V::Str(_) => 0x01,
                V::Int(_) => 0x02,
                V::Float(_) => 0x03,
                V::Ptr(_) => 0x04,
                V::Wide(_) => 0x05,
                V::Color(_) => 0x06,
                V::U64(_) => 0x07,
                V::I64(_) => 0x0A,
            };
            out.push(ty);
            out.extend_from_slice(key.as_bytes());
            out.push(0);
            match v {
                V::Map(inner) => write(inner, out),
                V::Str(s) => {
                    out.extend_from_slice(s.as_bytes());
                    out.push(0);
                }
                V::Wide(s) => {
                    for u in s.encode_utf16().chain([0]) {
                        out.extend_from_slice(&u.to_le_bytes());
                    }
                }
                V::Int(n) | V::Ptr(n) | V::Color(n) => out.extend_from_slice(&n.to_le_bytes()),
                V::Float(f) => out.extend_from_slice(&f.to_le_bytes()),
                V::U64(n) => out.extend_from_slice(&n.to_le_bytes()),
                V::I64(n) => out.extend_from_slice(&n.to_le_bytes()),
            }
        }
        out.push(0x08);
    }

    /// Escreve os pares como um arquivo binário: cada mapa termina em `0x08`.
    fn kv(entries: &[(&str, V)]) -> Vec<u8> {
        let mut out = Vec::new();
        write(entries, &mut out);
        out
    }

    #[test]
    fn nested_map_round_trip() {
        let bytes = kv(&[("a", V::Map(vec![("b", V::Str("x")), ("c", V::Int(7))]))]);
        let root = parse(&bytes).unwrap();
        assert_eq!(root.path(&["a", "b"]).and_then(Kv::as_str), Some("x"));
        assert_eq!(root.path(&["A", "C"]).and_then(Kv::as_i64), Some(7));
        assert!(root.path(&["a", "z"]).is_none());
        assert_eq!(root.get("a").unwrap().entries().len(), 2);
    }

    #[test]
    fn all_scalar_types() {
        let bytes = kv(&[
            ("s", V::Str("olá")),
            ("i", V::Int(-5)),
            ("f", V::Float(1.5)),
            ("p", V::Ptr(9)),
            ("w", V::Wide("日本")),
            ("c", V::Color(0x00ff_00ff)),
            ("u", V::U64(u64::MAX)),
            ("l", V::I64(-1 << 40)),
        ]);
        let root = parse(&bytes).unwrap();
        assert_eq!(root.get("s"), Some(&Kv::Str("olá".into())));
        assert_eq!(root.get("i"), Some(&Kv::Int(-5)));
        assert_eq!(root.get("f"), Some(&Kv::Float(1.5)));
        assert_eq!(root.get("p"), Some(&Kv::Int(9)));
        assert_eq!(root.get("w"), Some(&Kv::Str("日本".into())));
        assert_eq!(root.get("c"), Some(&Kv::Int(0x00ff_00ff)));
        assert_eq!(root.get("u"), Some(&Kv::UInt64(u64::MAX)));
        assert_eq!(root.get("l"), Some(&Kv::Int(-1 << 40)));
    }

    #[test]
    fn alternate_end_marker_closes_a_map() {
        let bytes = [0x00, b'a', 0, 0x02, b'n', 0, 1, 0, 0, 0, 0x0B, 0x08];
        let root = parse(&bytes).unwrap();
        assert_eq!(root.path(&["a", "n"]).and_then(Kv::as_i64), Some(1));
    }

    #[test]
    fn truncated_string_errors() {
        let bytes = kv(&[("name", V::Str("hello"))]);
        // Corta no meio do valor "hello".
        let cut = &bytes[..bytes.len() - 4];
        assert!(matches!(parse(cut), Err(KvError::Truncated(_))));
    }

    #[test]
    fn truncated_int_errors() {
        let bytes = kv(&[("n", V::Int(7))]);
        let cut = &bytes[..bytes.len() - 3];
        assert!(matches!(parse(cut), Err(KvError::Truncated(_))));
    }

    #[test]
    fn unterminated_nested_map_errors() {
        let bytes = kv(&[("a", V::Map(vec![("b", V::Int(1))]))]);
        // Sem os dois marcadores de fim: o mapa interno nunca fecha.
        let cut = &bytes[..bytes.len() - 2];
        assert!(matches!(parse(cut), Err(KvError::Truncated(_))));
    }

    #[test]
    fn unknown_type_errors() {
        let bytes = [0x7F, b'k', 0, 0x08];
        assert!(matches!(parse(&bytes), Err(KvError::UnknownType(0x7F, 0))));
    }

    /// `levels` mapas "m" aninhados dentro da raiz, com um inteiro no fundo.
    fn nested(levels: usize) -> Vec<u8> {
        let mut v = V::Int(1);
        for _ in 0..levels {
            v = V::Map(vec![("m", v)]);
        }
        kv(&[("m", v)])
    }

    #[test]
    fn deep_nesting_errors() {
        // `nested(n)` tem n mapas abaixo da raiz: 64 passa, 65 não.
        assert!(parse(&nested(64)).is_ok());
        assert!(matches!(parse(&nested(65)), Err(KvError::TooDeep)));
    }

    #[test]
    fn empty_input_is_empty_map() {
        let root = parse(&[]).unwrap();
        assert!(root.entries().is_empty());
        assert!(matches!(root, Kv::Map(_)));
    }

    #[test]
    fn string_table_keys_and_bounds_check() {
        let table = vec!["appinfo".to_string(), "executable".to_string()];
        let mut bytes = Vec::new();
        bytes.push(0x00);
        bytes.extend_from_slice(&0u32.to_le_bytes());
        bytes.push(0x01);
        bytes.extend_from_slice(&1u32.to_le_bytes());
        bytes.extend_from_slice(b"Game.exe\0");
        bytes.push(0x08);
        bytes.push(0x08);

        let root = parse_with_strings(&bytes, Some(&table)).unwrap();
        assert_eq!(
            root.path(&["appinfo", "executable"]).and_then(Kv::as_str),
            Some("Game.exe")
        );

        let mut bad = vec![0x01];
        bad.extend_from_slice(&99u32.to_le_bytes());
        bad.extend_from_slice(b"x\0");
        bad.push(0x08);
        assert!(matches!(
            parse_with_strings(&bad, Some(&table)),
            Err(KvError::InvalidStringIndex(99))
        ));
    }
}
