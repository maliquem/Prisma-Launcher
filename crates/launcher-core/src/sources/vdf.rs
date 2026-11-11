//! Pequenos auxiliares sobre a saída do `keyvalues-parser` (arquivos `.vdf` e `.acf`).

use keyvalues_parser::{Obj, Value};

/// Faz o parse do texto e devolve o objeto raiz (o valor da chave de nível superior).
pub fn parse_root(text: &str) -> Result<Obj<'_>, String> {
    let vdf = keyvalues_parser::parse(text).map_err(|e| e.to_string())?;
    match vdf.value {
        Value::Obj(obj) => Ok(obj),
        Value::Str(_) => Err("raiz sem objeto".to_string()),
    }
}

/// Valor em texto de uma chave direta, ignorando maiúsculas (a Steam não é consistente).
pub fn str_value<'a>(obj: &'a Obj<'_>, key: &str) -> Option<&'a str> {
    obj.iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .and_then(|(_, values)| values.iter().find_map(Value::get_str))
}

/// Filhos diretos que são objetos, como pares (chave, objeto).
pub fn child_objs<'a>(obj: &'a Obj<'_>) -> impl Iterator<Item = (&'a str, &'a Obj<'a>)> {
    obj.iter().flat_map(|(k, values)| {
        values
            .iter()
            .filter_map(move |v| v.get_obj().map(|o| (k.as_ref(), o)))
    })
}

/// Filhos que são texto, como pares (chave, valor).
pub fn child_strs<'a>(obj: &'a Obj<'_>) -> impl Iterator<Item = (&'a str, &'a str)> {
    obj.iter().flat_map(|(k, values)| {
        values
            .iter()
            .filter_map(move |v| v.get_str().map(|s| (k.as_ref(), s)))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_values_case_insensitively_and_unescapes() {
        let obj = parse_root("\"A\"\n{\n\"Path\" \"C:\\\\x\\\\y\"\n\"sub\"\n{\n\"k\" \"v\"\n}\n}")
            .unwrap();
        assert_eq!(str_value(&obj, "path"), Some("C:\\x\\y"));
        assert_eq!(str_value(&obj, "missing"), None);
        assert_eq!(child_objs(&obj).count(), 1);
        assert_eq!(child_strs(&obj).count(), 1);
    }

    #[test]
    fn garbage_is_an_error() {
        assert!(parse_root("\"A\" { lixo ]]]").is_err());
    }
}
