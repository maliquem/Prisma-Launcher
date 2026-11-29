//! Lojas no `Core`: estado, login, atualização dos jogos comprados e "Instalar".

use super::{Store, StoreError, StoreStatus, install_uri};
use crate::library::{Entries, Games, Settings, StoreLinks};
use crate::sources::SourceId;
use crate::{Core, CoreError, CoreEvent};

/// Hora (unix) da última atualização das lojas que deu certo.
const LAST_RUN: &str = "stores.last_run";
/// Intervalo da atualização automática ao abrir.
const EVERY: i64 = 6 * 3600;

impl Core {
    pub fn store_status(&self) -> Vec<StoreStatus> {
        self.stores.iter().map(|s| s.status()).collect()
    }

    fn store(&self, source: SourceId) -> Option<&dyn Store> {
        self.stores.iter().find(|s| s.source() == source).map(|s| s.as_ref())
    }

    /// Termina o login com o código capturado pela janela e devolve o estado novo da loja.
    pub async fn store_login(&self, source: SourceId, code: &str) -> Result<StoreStatus, StoreError> {
        let store = self.store(source).ok_or(StoreError::LoginFailed)?;
        store.login(code).await?;
        Ok(store.status())
    }

    /// Esquece a sessão. Os jogos já adicionados ficam.
    pub fn store_logout(&self, source: SourceId) {
        if let Some(s) = self.store(source) {
            s.logout();
        }
    }

    /// Pede a cada loja conectada os jogos comprados e adiciona os que a biblioteca não tem.
    /// Uma loja que falha vira `StoreFailed` e não para as outras. Devolve quantos jogos entraram.
    pub async fn refresh_stores(&self) -> usize {
        let Ok(_running) = self.stores_lock.try_lock() else { return 0 };
        let connected: Vec<_> = self.stores.iter().filter(|s| s.status().connected).collect();
        if connected.is_empty() {
            return 0;
        }
        (self.sink)(CoreEvent::StoresStarted);
        let (mut added, mut any_ok) = (0, false);
        for store in connected {
            match self.refresh_store(store.as_ref()).await {
                Ok((n, incomplete)) => {
                    added += n;
                    match incomplete {
                        None => any_ok = true,
                        // Parou no meio: o que veio entrou, o aviso aparece e a próxima rodada continua.
                        Some(e) => self.store_failed(store.source(), &e),
                    }
                }
                Err(e) => self.store_failed(store.source(), &e),
            }
        }
        if any_ok && let Err(e) = Settings::set(&self.db, LAST_RUN, &self.clock.now().to_string()) {
            tracing::warn!("gravar {LAST_RUN}: {e}");
        }
        (self.sink)(CoreEvent::StoresFinished { added });
        if added > 0 {
            (self.sink)(CoreEvent::LibraryChanged);
        }
        added
    }

    fn store_failed(&self, source: SourceId, e: &StoreError) {
        tracing::warn!(store = source.as_str(), error = %e, "loja não atualizou");
        (self.sink)(CoreEvent::StoreFailed { store: source, code: e.code().into() });
    }

    /// Quantos jogos entraram e, se a loja parou no meio, por quê (o parcial já está gravado).
    async fn refresh_store(&self, store: &dyn Store) -> Result<(usize, Option<StoreError>), StoreError> {
        let source = store.source();
        // "Só instalados": não pede os comprados. O que já entrou antes fica no banco, escondido (ver `list_games`).
        // Lista de removidos ou ignorados ilegível (`can_add`): nada entraria, e gravar `links` marcaria os jogos
        // como já vistos, sem a loja os oferecer de novo depois.
        if super::installed_only(&self.db, source) || !Games::can_add(&self.db, source)? {
            return Ok((0, None));
        }
        let known = Games::known_ids(&self.db, source)?;
        let owned = store.owned(&known).await?;
        StoreLinks::set_many(&self.db, source, &owned.links)?;
        let added = Games::add_owned(&self.db, self.clock.as_ref(), source, &owned.games)?.len();
        if added > 0 {
            Entries::auto_group(&self.db)?;
        }
        Ok((added, owned.incomplete))
    }

    /// Atualização automática: só se alguma loja está conectada e passaram 6 h da última.
    /// Faz a próxima `refresh_stores_if_due` rodar mesmo dentro das 6 h (login feito com a atualização adiada).
    pub fn stores_due_now(&self) {
        if let Err(e) = Settings::set(&self.db, LAST_RUN, &(self.clock.now() - EVERY).to_string()) {
            tracing::warn!("gravar {LAST_RUN}: {e}");
        }
    }

    pub async fn refresh_stores_if_due(&self) -> usize {
        let last = Settings::get(&self.db, LAST_RUN).ok().flatten().and_then(|v| v.parse::<i64>().ok());
        if last.is_some_and(|t| self.clock.now() - t < EVERY) {
            return 0;
        }
        self.refresh_stores().await
    }

    /// Abre a página de instalar do jogo no app da loja (só jogos não instalados de Steam, Epic e GOG).
    pub fn install_game(&self, id: i64) -> Result<(), CoreError> {
        let game = self.game(id)?;
        if game.installed {
            return Err(CoreError::InvalidArgument("game is already installed".into()));
        }
        let uri = install_uri(game.source, &game.source_id)
            .ok_or_else(|| CoreError::InvalidArgument("store has no install page".into()))?;
        self.shell.open_uri(&uri).map_err(CoreError::Launch)
    }
}

impl Core {
    #[cfg(test)]
    pub(crate) fn set_stores(&mut self, s: Vec<std::sync::Arc<dyn Store>>) {
        self.stores = s;
    }
}
