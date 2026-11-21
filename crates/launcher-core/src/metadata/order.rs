//! Ordem global de preferência entre as fontes de metadados (Plano 16): uma lista para o texto
//! e outra para a arte, gravadas em `settings` como ids separados por vírgula (`-` na frente
//! desliga a fonte). O preferido de cada jogo (`pref.text`, `pref.art`) continua valendo por cima.

use crate::library::{Db, DbError, Settings};

pub const TEXT_KEY: &str = "metadata.order.text";
pub const ART_KEY: &str = "metadata.order.art";

/// Ordem padrão do texto.
const TEXT_DEFAULT: [&str; 3] = ["igdb", "steam", "gog"];
/// Ordem padrão da arte; `xbox_local` por último, como antes de existir a ordem global.
const ART_DEFAULT: [&str; 4] = ["steam_local", "steamgriddb", "igdb", "xbox_local"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OrderKind {
    Text,
    Art,
}

impl OrderKind {
    pub fn key(self) -> &'static str {
        match self {
            OrderKind::Text => TEXT_KEY,
            OrderKind::Art => ART_KEY,
        }
    }

    /// A lista que a configuração `key` grava, se for uma das duas.
    pub fn of_key(key: &str) -> Option<OrderKind> {
        [OrderKind::Text, OrderKind::Art].into_iter().find(|k| k.key() == key)
    }

    fn defaults(self) -> &'static [&'static str] {
        match self {
            OrderKind::Text => &TEXT_DEFAULT,
            OrderKind::Art => &ART_DEFAULT,
        }
    }
}

/// Fontes em ordem de preferência, cada uma ligada ou não.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SourceOrder(Vec<(String, bool)>);

impl SourceOrder {
    pub fn load(db: &Db, kind: OrderKind) -> Result<SourceOrder, DbError> {
        Ok(Self::parse(kind, Settings::get(db, kind.key())?.as_deref()))
    }

    /// Valor ausente ou ilegível dá o padrão. Id desconhecido some; id conhecido que falta entra
    /// no fim, ligado (uma fonte nova não desaparece da lista).
    pub fn parse(kind: OrderKind, raw: Option<&str>) -> SourceOrder {
        let defaults = kind.defaults();
        let mut out: Vec<(String, bool)> = Vec::new();
        for item in raw.unwrap_or("").split(',') {
            let item = item.trim();
            let (id, on) = item.strip_prefix('-').map_or((item, true), |id| (id, false));
            if defaults.contains(&id) && !out.iter().any(|(o, _)| o == id) {
                out.push((id.to_string(), on));
            }
        }
        for id in defaults {
            if !out.iter().any(|(o, _)| o == id) {
                out.push(((*id).to_string(), true));
            }
        }
        SourceOrder(out)
    }

    pub fn to_setting(&self) -> String {
        let items: Vec<String> = self
            .0
            .iter()
            .map(|(id, on)| if *on { id.clone() } else { format!("-{id}") })
            .collect();
        items.join(",")
    }

    /// Posição na ordem: as ligadas primeiro, depois as desligadas (reserva do que já estava
    /// gravado) e por fim a fonte que não está na lista.
    pub fn rank(&self, provider: &str) -> usize {
        match self.0.iter().position(|(id, _)| id == provider) {
            Some(i) if self.0[i].1 => i,
            Some(i) => self.0.len() + i,
            None => 2 * self.0.len(),
        }
    }

    /// `Some(ligada)` se a fonte está na lista, `None` se não está.
    fn listed(&self, provider: &str) -> Option<bool> {
        self.0.iter().find(|(id, _)| id == provider).map(|(_, on)| *on)
    }

    /// Alguma fonte desligada em `before` está ligada aqui.
    pub fn turns_on_any(&self, before: &SourceOrder) -> bool {
        self.0.iter().any(|(id, on)| *on && !before.enabled(id))
    }

    /// Só `false` quando a lista traz a fonte desligada: quem não está na lista conta como ligado.
    pub fn enabled(&self, provider: &str) -> bool {
        self.0.iter().all(|(id, on)| id != provider || *on)
    }
}

/// As duas listas juntas, lidas de uma vez para a fila.
#[derive(Clone, Debug)]
pub struct SourceOrders {
    pub text: SourceOrder,
    pub art: SourceOrder,
}

impl SourceOrders {
    /// A fila nem pergunta à fonte que está desligada em alguma lista e ligada em nenhuma. Quem só
    /// existe em uma lista (Steam e GOG no texto, Steam local e Xbox na arte) conta só essa.
    pub fn skips(&self, provider: &str) -> bool {
        let l = [self.text.listed(provider), self.art.listed(provider)];
        l.contains(&Some(false)) && !l.contains(&Some(true))
    }

    pub fn load(db: &Db) -> Result<SourceOrders, DbError> {
        Ok(SourceOrders {
            text: SourceOrder::load(db, OrderKind::Text)?,
            art: SourceOrder::load(db, OrderKind::Art)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(raw: &str) -> SourceOrder {
        SourceOrder::parse(OrderKind::Text, Some(raw))
    }

    #[test]
    fn missing_or_garbage_gives_the_default() {
        for raw in [None, Some(""), Some(" , ,-")] {
            assert_eq!(SourceOrder::parse(OrderKind::Text, raw).to_setting(), "igdb,steam,gog");
        }
        assert_eq!(
            SourceOrder::parse(OrderKind::Art, None).to_setting(),
            "steam_local,steamgriddb,igdb,xbox_local"
        );
    }

    #[test]
    fn keeps_order_and_off_flag() {
        let o = text("gog, -steam ,igdb");
        assert_eq!(o.to_setting(), "gog,-steam,igdb");
        assert!(o.rank("gog") < o.rank("igdb"));
        assert!(o.enabled("gog") && !o.enabled("steam"));
        assert!(o.rank("igdb") < o.rank("steam"), "desligada vai para trás das ligadas");
    }

    #[test]
    fn unknown_ids_go_away_and_missing_ones_come_back_on() {
        let o = text("nope,steam,steam,-nada");
        assert_eq!(o.to_setting(), "steam,igdb,gog");
    }

    #[test]
    fn skips_only_when_off_everywhere_it_is_listed() {
        let o = |t: &str, a: &str| SourceOrders {
            text: SourceOrder::parse(OrderKind::Text, Some(t)),
            art: SourceOrder::parse(OrderKind::Art, Some(a)),
        };
        assert!(o("-gog", "").skips("gog"), "GOG só existe no texto");
        assert!(o("", "-steam_local").skips("steam_local"));
        assert!(o("-igdb", "-igdb").skips("igdb"));
        assert!(!o("-igdb", "").skips("igdb"), "ainda ligado na arte");
        assert!(!o("", "").skips("igdb") && !o("-gog", "").skips("outro"));
    }

    #[test]
    fn turns_on_only_when_an_off_source_comes_back() {
        assert!(text("igdb,-steam,gog").turns_on_any(&text("-igdb,-steam,gog")));
        assert!(text("").turns_on_any(&text("-gog")), "restaurar o padrão liga");
        assert!(!text("steam,igdb,gog").turns_on_any(&text("")), "só mudar a posição não liga");
        assert!(!text("-steam").turns_on_any(&text("")), "desligar não liga");
        assert_eq!(OrderKind::of_key(ART_KEY), Some(OrderKind::Art));
        assert_eq!(OrderKind::of_key("tray.on_launch"), None);
    }

    /// A interface (`src/data/sourceOrder.ts`) repete a ordem padrão: este teste falha se divergirem.
    #[test]
    fn defaults_match_the_interface() {
        let ts = include_str!("../../../../src/data/sourceOrder.ts");
        for (name, ids) in [("text", &TEXT_DEFAULT[..]), ("art", &ART_DEFAULT[..])] {
            let list: Vec<String> = ids.iter().map(|id| format!("\"{id}\"")).collect();
            let line = format!("{name}: [{}],", list.join(", "));
            assert!(ts.contains(&line), "sourceOrder.ts deveria ter `{line}`");
        }
    }

    #[test]
    fn unlisted_provider_is_enabled_and_last() {
        let o = text("steam");
        assert!(o.enabled("outro"));
        assert!(o.rank("outro") > o.rank("gog"));
    }

    #[test]
    fn loads_from_settings_and_falls_back() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(SourceOrders::load(&db).unwrap().text.to_setting(), "igdb,steam,gog");
        Settings::set(&db, TEXT_KEY, "steam,-igdb").unwrap();
        assert_eq!(SourceOrders::load(&db).unwrap().text.to_setting(), "steam,-igdb,gog");
    }
}
