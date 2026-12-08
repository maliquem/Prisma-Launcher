//! Fila de metadados em segundo plano: consulta os provedores, decide sozinha quando o
//! nome casa com clareza, pede confirmação quando não, e baixa texto e arte.

use std::collections::VecDeque;
use std::future::Future;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;

use super::{
    ArtKind, Candidate, Decision, Fetched, Http, MetadataProvider, MetadataStore, ProviderError,
    SourceOrders, decide, decide_cross,
};
use crate::clock::Clock;
use crate::events::{CoreEvent, EventSink};
use crate::library::{Db, DbError, Game, Games, MetadataState};
use crate::media::{ArtAttempts, MediaCache, MediaStore, ScreenshotStore};
use crate::sources::SourceId;

const MAX_ATTEMPTS: u32 = 3;
/// Falhas passageiras seguidas (rede, 5xx, limite) que tiram um provedor do resto da rodada.
const MAX_STRIKES: u32 = 3;
/// `Retry-After` maior que isto não é esperado: o erro volta e o jogo fica para depois.
const MAX_RETRY_AFTER_SECS: u64 = 30;
const DEFAULT_EXT: &str = "jpg";
/// Os provedores cuja arte é um caminho de arquivo local.
const LOCAL_ART_PROVIDERS: [&str; 2] = ["steam_local", "xbox_local"];

/// O que aconteceu com uma arte em `store_art`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ArtOutcome {
    Stored,
    /// Falhou de um jeito que pode passar (rede, 5xx, disco): não marca como tentada.
    Retry,
    /// Falhou para sempre (4xx, endereço que não é http): conta como tentada.
    Rejected,
}

fn is_web_url(s: &str) -> bool {
    reqwest::Url::parse(s).is_ok_and(|u| matches!(u.scheme(), "http" | "https"))
}

#[derive(Debug, thiserror::Error)]
pub enum QueueError {
    #[error("provider: {0}")]
    Provider(#[from] ProviderError),
    #[error("db: {0}")]
    Db(#[from] DbError),
    #[error("game not found")]
    NotFound,
}

/// A escolha feita à mão em `choose` (`provedor:id`), em `game_overrides`: a fila a reaplica
/// quando o jogo volta a ser buscado (ex.: depois de "Apagar todos os metadados").
pub const PICK_KEY: &str = "metadata.pick";

/// O jogo que o IGDB achou para um jogo de emulador (`ano|nome`, ano vazio se não há), em
/// `game_overrides`: o SteamGridDB busca por esse nome, não pelo do arquivo.
pub const MATCH_KEY: &str = "metadata.match";
/// Alcance da busca automática: `all` (padrão) ou `installed`. Com `installed`, os outros jogos
/// buscam ao abrir a página deles ou quando são instalados.
pub const SCOPE_KEY: &str = "metadata.scope";

/// Só os instalados na busca automática?
pub fn installed_only(db: &Db) -> Result<bool, DbError> {
    Ok(crate::library::Settings::get(db, SCOPE_KEY)?.as_deref() == Some("installed"))
}

/// Quantos jogos cada alcance cobre.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct ScopeCounts {
    pub all: usize,
    pub installed: usize,
}

pub fn scope_counts(db: &Db) -> Result<ScopeCounts, DbError> {
    let games = Games::list(db)?;
    Ok(ScopeCounts { all: games.len(), installed: games.iter().filter(|g| g.installed).count() })
}

const IGDB: &str = "igdb";
const STEAMGRIDDB: &str = "steamgriddb";

/// Nome e ano do jogo que o IGDB achou (o cruzamento com o SteamGridDB usa os dois).
#[derive(Clone, Debug, PartialEq)]
struct Identity {
    name: String,
    year: Option<i32>,
}

impl Identity {
    fn of(c: &Candidate) -> Identity {
        Identity { name: c.name.clone(), year: c.year }
    }

    fn parse(v: &str) -> Option<Identity> {
        let (year, name) = v.split_once('|')?;
        (!name.trim().is_empty()).then(|| Identity { name: name.to_string(), year: year.parse().ok() })
    }

    fn encode(&self) -> String {
        format!("{}|{}", self.year.map(|y| y.to_string()).unwrap_or_default(), self.name)
    }
}

/// A escolha à mão (`provedor`, `id`) de um jogo de emulador; nos outros a fila a reaplica sozinha.
fn cross_pick(game: &Game, overrides: &std::collections::HashMap<String, String>) -> Option<(String, String)> {
    let pick = overrides.get(PICK_KEY)?.split_once(':')?;
    (game.source == SourceId::Emulator).then(|| (pick.0.to_string(), pick.1.to_string()))
}

/// Quantos jogos já feitos e quantos próximos o retrato da fila mostra.
const SNAPSHOT_SIDE: usize = 5;

/// Como terminou a busca de um jogo.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum QueueResult {
    Done,
    /// Nenhum provedor tinha o jogo.
    NoData,
    NeedsConfirm,
    /// Falhou de um jeito que passa (rede, chave, limite): o jogo segue pendente.
    Error,
}

/// Um jogo no retrato da fila; `result` só nos que já foram feitos.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueEntry {
    pub game_id: i64,
    pub name: String,
    pub result: Option<QueueResult>,
}

/// O que a fila fez e vai fazer: os últimos feitos (do mais antigo ao mais novo), o jogo em
/// andamento, os próximos e quantos pendentes restam nesta volta.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueSnapshot {
    pub recent: Vec<QueueEntry>,
    pub current: Option<QueueEntry>,
    pub upcoming: Vec<QueueEntry>,
    pub pending: usize,
}

#[derive(Default)]
struct Progress {
    current: Option<QueueEntry>,
    recent: VecDeque<QueueEntry>,
    /// Os que faltam na volta que está rodando, na ordem em que serão buscados.
    todo: VecDeque<Game>,
}

/// Uma volta por vez, sem perder pedido: quem chega com a volta rodando só deixa a marca
/// `again`, e quem roda a vê antes ou logo depois de soltar a trava e roda de novo.
#[derive(Default)]
struct SingleFlight {
    running: AtomicBool,
    again: AtomicBool,
}

/// Solta a trava mesmo se a volta der pane.
struct RunGuard<'a>(&'a AtomicBool);

impl Drop for RunGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl SingleFlight {
    /// Roda `f` até não sobrar pedido; devolve a soma, ou 0 se outra volta já rodava.
    async fn run<F, Fut>(&self, mut f: F) -> usize
    where
        F: FnMut() -> Fut,
        Fut: Future<Output = usize>,
    {
        // A marca vem antes da trava: se a trava estava presa, quem a segura vê a marca.
        self.again.store(true, Ordering::SeqCst);
        let mut total = 0;
        while self.again.load(Ordering::SeqCst) && !self.running.swap(true, Ordering::SeqCst) {
            let _release = RunGuard(&self.running);
            while self.again.swap(false, Ordering::SeqCst) {
                total += f().await;
            }
        }
        total
    }

    fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
}

pub struct MetadataQueue {
    db: Arc<Db>,
    providers: Vec<Arc<dyn MetadataProvider>>,
    media: Arc<MediaCache>,
    http: Arc<Http>,
    clock: Arc<dyn Clock>,
    sink: EventSink,
    progress: Mutex<Progress>,
    pending_run: SingleFlight,
    art_run: SingleFlight,
    /// Sobe a cada "Apagar todos os metadados": o jogo que estava sendo buscado antes não se
    /// marca `Done` depois (o texto dele pode ter sido apagado no meio) e volta na próxima volta.
    epoch: AtomicU64,
    /// Jogos buscados agora por pedido (página aberta), para não buscar o mesmo duas vezes juntos.
    on_demand: Mutex<std::collections::HashSet<i64>>,
    /// Falhas passageiras seguidas por provedor nesta rodada: sem rede, não insiste jogo por jogo.
    strikes: Mutex<std::collections::HashMap<&'static str, u32>>,
}

/// Executa uma chamada de provedor com até 3 tentativas. Espera `retry_after` em
/// `RateLimited` (se houver, até 30 s; mais que isso desiste na hora) e 1 s, 2 s, 4 s em
/// `Http(>=500)`/`Network`.
async fn with_retry<T, F, Fut>(mut call: F) -> Result<T, ProviderError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, ProviderError>>,
{
    let mut attempt = 0;
    loop {
        let err = match call().await {
            Ok(v) => return Ok(v),
            Err(e) => e,
        };
        attempt += 1;
        let backoff = Duration::from_secs(1 << (attempt - 1));
        let wait = match &err {
            ProviderError::RateLimited {
                retry_after: Some(s),
            } if *s > MAX_RETRY_AFTER_SECS => return Err(err),
            ProviderError::RateLimited { retry_after } => {
                retry_after.map_or(backoff, Duration::from_secs)
            }
            ProviderError::Http(s) if *s >= 500 => backoff,
            ProviderError::Network(_) => backoff,
            _ => return Err(err),
        };
        if attempt >= MAX_ATTEMPTS {
            return Err(err);
        }
        tokio::time::sleep(wait).await;
    }
}

/// Falha que pode passar sozinha ou com uma chave nova: o jogo fica `Pending` para a
/// próxima atualização em vez de desistir.
fn is_transient(e: &ProviderError) -> bool {
    match e {
        ProviderError::NoCredentials
        | ProviderError::Network(_)
        | ProviderError::RateLimited { .. } => true,
        ProviderError::Http(s) => *s >= 500,
        ProviderError::Parse(_) => false,
    }
}

/// Extensão do caminho de uma URL (sem consulta nem fragmento), em minúsculas.
fn ext_of(s: &str) -> String {
    let path = s.split(['?', '#']).next().unwrap_or(s);
    Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_lowercase)
        .filter(|e| !e.is_empty() && e.len() <= 5 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or_else(|| DEFAULT_EXT.to_string())
}

impl MetadataQueue {
    pub fn new(
        db: Arc<Db>,
        providers: Vec<Arc<dyn MetadataProvider>>,
        media: Arc<MediaCache>,
        http: Arc<Http>,
        clock: Arc<dyn Clock>,
        sink: EventSink,
    ) -> MetadataQueue {
        MetadataQueue {
            db,
            providers,
            media,
            http,
            clock,
            sink,
            progress: Mutex::default(),
            pending_run: SingleFlight::default(),
            art_run: SingleFlight::default(),
            epoch: AtomicU64::new(0),
            on_demand: Mutex::default(),
            strikes: Mutex::default(),
        }
    }

    /// A raiz da pasta de mídia (para apagar só o que está dentro dela).
    pub fn media_root(&self) -> &Path {
        self.media.root()
    }

    /// Os dados foram apagados: o que estava em andamento não pode mais se marcar como feito.
    pub fn invalidate(&self) {
        self.epoch.fetch_add(1, Ordering::SeqCst);
    }

    /// Grava o estado final se o jogo segue `pending` e nada foi apagado desde `epoch`. A época é
    /// lida dentro da trava do banco, então um apagar nunca cai entre a conferência e a gravação.
    fn settle(&self, game_id: i64, state: MetadataState, epoch: u64) -> Result<bool, DbError> {
        Games::set_metadata_state_if_pending(&self.db, game_id, state, || {
            self.epoch.load(Ordering::SeqCst) == epoch
        })
    }

    /// Os jogos `Pending`, na ordem da fila: primeiro os que a biblioteca mostra (um "só instalados"
    /// não gasta a volta nos milhares de comprados que ela esconde), depois os outros, por id.
    fn pending_order(&self) -> Result<VecDeque<Game>, DbError> {
        let games = Games::list(&self.db)?;
        let shown = crate::stores::shown_rows(&self.db, &games);
        let installed_only = installed_only(&self.db)?;
        let mut todo: Vec<Game> = games
            .into_iter()
            .filter(|g| g.metadata_state == MetadataState::Pending && (g.installed || !installed_only))
            .collect();
        todo.sort_by_key(|g| (!shown.contains(&g.id), g.id));
        Ok(todo.into())
    }

    /// Os jogos já feitos, o atual e os próximos 5, na ordem em que a fila os busca.
    pub fn snapshot(&self) -> Result<QueueSnapshot, DbError> {
        let next = |todo: &VecDeque<Game>| -> (Vec<QueueEntry>, usize) {
            let first = todo.iter().take(SNAPSHOT_SIDE);
            (first.map(|g| QueueEntry { game_id: g.id, name: g.name.clone(), result: None }).collect(), todo.len())
        };
        let (current, recent, live) = {
            let p = self.progress.lock().unwrap_or_else(|e| e.into_inner());
            let live = (p.current.is_some() || self.pending_run.is_running()).then(|| next(&p.todo));
            (p.current.clone(), p.recent.iter().cloned().collect(), live)
        };
        // Rodando, os próximos são o que sobra da volta; parada, é a ordem de uma volta nova.
        let (upcoming, pending) = match live {
            Some(l) => l,
            None => next(&self.pending_order()?),
        };
        Ok(QueueSnapshot { recent, current, upcoming, pending })
    }

    /// Tira o próximo da fila e o marca como atual, sob a mesma trava que `process_one` olha: um jogo
    /// nunca fica entre os dois sem estar em nenhum. Pula o que `process_one` já está buscando.
    fn next(&self) -> Option<Game> {
        let game = {
            let mut p = self.progress.lock().unwrap_or_else(|e| e.into_inner());
            loop {
                let game = p.todo.pop_front()?;
                if !self.on_demand.lock().unwrap_or_else(|e| e.into_inner()).contains(&game.id) {
                    p.current = Some(QueueEntry { game_id: game.id, name: game.name.clone(), result: None });
                    break game;
                }
            }
        };
        (self.sink)(CoreEvent::MetadataQueueChanged);
        Some(game)
    }

    fn finish(&self, game: &Game, result: QueueResult) {
        {
            let mut p = self.progress.lock().unwrap_or_else(|e| e.into_inner());
            if p.current.as_ref().is_some_and(|c| c.game_id == game.id) {
                p.current = None;
            }
            if p.recent.len() == SNAPSHOT_SIDE {
                p.recent.pop_front();
            }
            p.recent.push_back(QueueEntry {
                game_id: game.id,
                name: game.name.clone(),
                result: Some(result),
            });
        }
        (self.sink)(CoreEvent::MetadataQueueChanged);
    }

    /// Processa os jogos `Pending`, um de cada vez. Devolve quantos receberam
    /// metadados (estado `Done`). Com a fila já rodando, só pede uma volta a mais no fim dela
    /// (duas voltas juntas repetiriam as consultas) e devolve 0.
    pub async fn process_pending(&self) -> usize {
        self.pending_run.run(|| self.run_pending()).await
    }

    /// Busca agora um jogo `Pending` que a fila automática deixou de fora (alcance "só instalados"): a
    /// página dele abriu. Se a volta em andamento já o tem, não repete. Devolve se ele recebeu dados.
    pub async fn process_one(&self, game_id: i64) -> Result<bool, DbError> {
        let Some(game) = Games::get(&self.db, game_id)? else { return Ok(false) };
        if game.metadata_state != MetadataState::Pending {
            return Ok(false);
        }
        {
            let p = self.progress.lock().unwrap_or_else(|e| e.into_inner());
            let queued = p.current.as_ref().is_some_and(|c| c.game_id == game_id) || p.todo.iter().any(|g| g.id == game_id);
            if queued || !self.on_demand.lock().unwrap_or_else(|e| e.into_inner()).insert(game_id) {
                return Ok(false);
            }
        }
        // Fora de uma volta ninguém zera as faltas: a página aberta sempre tenta de novo.
        if !self.pending_run.is_running() {
            self.strikes.lock().unwrap_or_else(|e| e.into_inner()).clear();
        }
        let r = self.process_game(&game).await;
        self.on_demand.lock().unwrap_or_else(|e| e.into_inner()).remove(&game_id);
        r
    }

    async fn run_pending(&self) -> usize {
        let todo = match self.pending_order() {
            Ok(g) => g,
            Err(e) => {
                tracing::warn!("metadata queue: listing games failed: {e}");
                return 0;
            }
        };
        self.progress.lock().unwrap_or_else(|e| e.into_inner()).todo = todo;
        self.strikes.lock().unwrap_or_else(|e| e.into_inner()).clear();
        let mut updated = 0;
        loop {
            let Some(game) = self.next() else { break };
            let game = &game;
            let outcome = self.process_game(game).await;
            // O estado que ficou no banco diz o resultado; `Pending` é falha que passa.
            let result = match (&outcome, Games::get(&self.db, game.id)) {
                (Ok(_), Ok(Some(g))) => match g.metadata_state {
                    MetadataState::Done => QueueResult::Done,
                    MetadataState::None => QueueResult::NoData,
                    MetadataState::NeedsConfirm => QueueResult::NeedsConfirm,
                    MetadataState::Pending => QueueResult::Error,
                },
                _ => QueueResult::Error,
            };
            self.finish(game, result);
            match outcome {
                Ok(true) => updated += 1,
                Ok(false) => {}
                Err(e) => tracing::warn!("metadata queue: game {} failed: {e}", game.id),
            }
        }
        self.strikes.lock().unwrap_or_else(|e| e.into_inner()).clear();
        updated
    }

    /// Estado final: continua `Pending` se algum provedor falhou de um jeito que passa sozinho
    /// (rede, HTTP 5xx, limite de uso), mesmo que texto ou arte de outro tenha entrado: o que
    /// faltou (a nota da loja, por exemplo) vem na próxima volta; senão `Done` se algum provedor gravou texto ou arte; senão `NeedsConfirm` se
    /// algum pediu confirmação; senão `Pending` se faltou chave; senão `None`.
    ///
    /// Jogo de emulador (cruzamento): o IGDB roda primeiro e diz qual é o jogo; o SteamGridDB busca
    /// pelo nome que o IGDB achou. IGDB em dúvida ou SteamGridDB sem esse jogo, sem escolha à mão,
    /// deixam o jogo `NeedsConfirm` (a Análise manual), mesmo com algo gravado.
    async fn process_game(&self, game: &Game) -> Result<bool, DbError> {
        let epoch = self.epoch.load(Ordering::SeqCst);
        let cross = game.source == SourceId::Emulator;
        if !cross {
            if let Some(done) = self.reapply_pick(game, epoch).await? {
                return Ok(done);
            }
        }
        let searched = crate::platform::search_game(game);
        let game = &*searched;
        let orders = SourceOrders::load(&self.db)?;
        let overrides = Games::overrides(&self.db, game.id)?;
        let pick = cross_pick(game, &overrides);
        // Identidade escolhida à mão vale; sem ela, a busca do IGDB desta volta decide.
        let mut identity = pick
            .as_ref()
            .filter(|p| p.0 == IGDB)
            .and_then(|_| Identity::parse(overrides.get(MATCH_KEY)?));
        let mut providers: Vec<&Arc<dyn MetadataProvider>> = self.providers.iter().collect();
        if cross {
            providers.sort_by_key(|p| p.name() != IGDB);
        }
        let mut applied = false;
        let mut needs_confirm = false;
        let mut unsure = false;
        let mut retry_later = false;
        // Falha passageira que não é chave ausente: sem chave, ficar `Pending` seria para sempre.
        let mut offline = false;
        for provider in providers {
            // Fonte desligada (Plano 16): nem é consultada.
            if orders.skips(provider.name()) {
                continue;
            }
            // Já falhou de novo e de novo nesta rodada: o jogo fica para a próxima sem gastar a espera.
            if self.strikes_of(provider.name()) >= MAX_STRIKES {
                retry_later = true;
                offline = true;
                continue;
            }
            let picked = pick.as_ref().is_some_and(|p| p.0 == provider.name());
            let crossing = cross && !picked && provider.name() == STEAMGRIDDB;
            // IGDB em dúvida: a arte espera a resposta da pessoa, não busca pelo nome do arquivo.
            if crossing && unsure {
                continue;
            }
            let decision = match self
                .decision(game, provider.as_ref(), pick.as_ref(), identity.as_ref().filter(|_| crossing))
                .await
            {
                Ok(d) => d,
                Err(e) => {
                    retry_later |= is_transient(&e);
                    offline |= self.strike(provider.name(), &e);
                    if !matches!(e, ProviderError::NoCredentials) {
                        tracing::warn!(
                            "metadata: {} find failed for game {}: {e}",
                            provider.name(),
                            game.id
                        );
                    }
                    continue;
                }
            };
            if cross && provider.name() == IGDB && !picked {
                identity = match &decision {
                    Decision::Apply(c) => Some(Identity::of(c)),
                    _ => None,
                };
                Games::set_override(&self.db, game.id, MATCH_KEY, identity.as_ref().map(Identity::encode).as_deref())?;
                unsure |= matches!(decision, Decision::Confirm(_));
            }
            if crossing && identity.is_some() && !matches!(decision, Decision::Apply(_)) {
                unsure = true;
            }
            match decision {
                Decision::Apply(c) => match self.apply(game.id, provider.as_ref(), &c, Some(&orders)).await {
                    Ok(saved) => {
                        applied |= saved;
                        self.clear_strikes(provider.name());
                    }
                    Err(QueueError::Provider(e)) => {
                        retry_later |= is_transient(&e);
                        offline |= self.strike(provider.name(), &e);
                        tracing::warn!(
                            "metadata: {} apply failed for game {}: {e}",
                            provider.name(),
                            game.id
                        )
                    }
                    Err(e) => {
                        tracing::warn!(
                            "metadata: {} apply failed for game {}: {e}",
                            provider.name(),
                            game.id
                        )
                    }
                },
                Decision::Confirm(_) => {
                    needs_confirm = true;
                    self.clear_strikes(provider.name());
                }
                Decision::Nothing => {}
            }
        }
        if offline {
            // Faltou a parte de um provedor: ela vem na próxima atualização. Regravar o resto é
            // idempotente (arquivo com nome de hash, gravação por upsert).
            if applied {
                (self.sink)(CoreEvent::MetadataUpdated { game_id: game.id });
            }
            return Ok(applied);
        }
        let state = if unsure && pick.is_none() {
            MetadataState::NeedsConfirm
        } else if applied {
            MetadataState::Done
        } else if needs_confirm {
            MetadataState::NeedsConfirm
        } else if retry_later {
            return Ok(false);
        } else {
            MetadataState::None
        };
        // Só grava se o jogo ainda estiver pendente: uma escolha do usuário feita
        // enquanto a fila consultava os provedores prevalece.
        if !self.settle(game.id, state, epoch)? {
            return Ok(false);
        }
        match state {
            MetadataState::Done => (self.sink)(CoreEvent::MetadataUpdated { game_id: game.id }),
            MetadataState::NeedsConfirm => {
                (self.sink)(CoreEvent::NeedsConfirmation { game_id: game.id })
            }
            _ => {}
        }
        Ok(applied)
    }

    fn strikes_of(&self, provider: &str) -> u32 {
        self.strikes.lock().unwrap_or_else(|e| e.into_inner()).get(provider).copied().unwrap_or(0)
    }

    /// Conta a falha passageira que não é chave ausente e diz se foi uma (o jogo fica `Pending`).
    /// `Ok` vazio não zera: as lojas respondem vazio sem rede para jogo de outra fonte.
    fn strike(&self, provider: &'static str, e: &ProviderError) -> bool {
        let offline = is_transient(e) && !matches!(e, ProviderError::NoCredentials);
        if offline {
            *self.strikes.lock().unwrap_or_else(|e| e.into_inner()).entry(provider).or_default() += 1;
        }
        offline
    }

    fn clear_strikes(&self, provider: &str) {
        self.strikes.lock().unwrap_or_else(|e| e.into_inner()).remove(provider);
    }

    /// O que fazer com `provider` neste jogo: a escolha à mão (`pick`) é aplicada sem buscar; com
    /// `identity` (cruzamento), busca pelo nome do IGDB e aceita só o mesmo nome; senão, busca pelo
    /// nome do jogo e decide pela confiança.
    async fn decision(
        &self,
        game: &Game,
        provider: &dyn MetadataProvider,
        pick: Option<&(String, String)>,
        identity: Option<&Identity>,
    ) -> Result<Decision, ProviderError> {
        if let Some((_, id)) = pick.filter(|p| p.0 == provider.name()) {
            return Ok(Decision::Apply(Candidate {
                provider: provider.name(),
                provider_id: id.clone(),
                name: game.name.clone(),
                year: None,
                cover_url: None,
                confidence: 1.0,
            }));
        }
        if let Some(i) = identity {
            let renamed = Game { name: i.name.clone(), ..game.clone() };
            let cands = with_retry(|| provider.find(&renamed)).await?;
            return Ok(decide_cross(cands, &i.name, i.year));
        }
        Ok(decide(with_retry(|| provider.find(game)).await?))
    }

    /// A escolha feita à mão (`PICK_KEY`) vale mais que a busca: reaplica o mesmo candidato.
    /// `None`: sem escolha, ou o provedor dela não existe mais ou recusou o id, e a busca segue.
    /// `Some(false)`: falha que passa (o jogo segue pendente).
    async fn reapply_pick(&self, game: &Game, epoch: u64) -> Result<Option<bool>, DbError> {
        let game_id = game.id;
        let Some(pick) = Games::overrides(&self.db, game_id)?.remove(PICK_KEY) else {
            return Ok(None);
        };
        let Some((provider, id)) = pick.split_once(':') else {
            return Ok(None);
        };
        if SourceOrders::load(&self.db)?.skips(provider) {
            return Ok(None);
        }
        let Some(p) = self.providers.iter().find(|p| p.name() == provider) else {
            return Ok(None);
        };
        let cand = Candidate {
            provider: p.name(),
            provider_id: id.to_string(),
            name: game.name.clone(),
            year: None,
            cover_url: None,
            confidence: 1.0,
        };
        match self.apply(game_id, p.as_ref(), &cand, None).await {
            Ok(_) => {
                if self.settle(game_id, MetadataState::Done, epoch)? {
                    (self.sink)(CoreEvent::MetadataUpdated { game_id });
                }
                Ok(Some(true))
            }
            Err(QueueError::Provider(e)) if is_transient(&e) => Ok(Some(false)),
            Err(e) => {
                tracing::warn!("metadata: escolha {pick} do jogo {game_id} falhou: {e}");
                Ok(None)
            }
        }
    }

    /// Busca o conteúdo do candidato e grava texto e arte. Falha de arte não é fatal.
    /// Devolve se gravou alguma coisa (texto, arte ou capturas). Com `orders`,
    /// o que a fonte desligada traria (texto, ou arte e capturas) é descartado; sem ele (escolha
    /// manual da usuária) grava tudo.
    async fn apply(
        &self,
        game_id: i64,
        provider: &dyn MetadataProvider,
        cand: &Candidate,
        orders: Option<&SourceOrders>,
    ) -> Result<bool, QueueError> {
        let fetched: Fetched = with_retry(|| provider.fetch(cand)).await?;
        let text_on = orders.is_none_or(|o| o.text.enabled(provider.name()));
        let art_on = orders.is_none_or(|o| o.art.enabled(provider.name()));
        let mut saved = false;
        if text_on && !fetched.text.is_empty() {
            MetadataStore::save_text(
                &self.db,
                game_id,
                provider.name(),
                &fetched.text,
                self.clock.now(),
            )?;
            saved = true;
        }
        for (kind, src) in fetched.art.iter().filter(|_| art_on) {
            saved |= self.store_art(game_id, provider, *kind, src).await? == ArtOutcome::Stored;
        }
        if art_on && !fetched.screenshots.is_empty() {
            ScreenshotStore::replace(&self.db, game_id, provider.name(), &fetched.screenshots)?;
            saved = true;
        }
        Ok(saved)
    }

    /// Baixa (ou lê do disco) uma arte e a guarda. Falha de download ou de gravação não é
    /// fatal: só esta arte fica de fora, e o resultado diz se vale tentar de novo.
    async fn store_art(
        &self,
        game_id: i64,
        provider: &dyn MetadataProvider,
        kind: ArtKind,
        src: &str,
    ) -> Result<ArtOutcome, DbError> {
        // Só a arte local da Steam e do Xbox é um caminho no disco; o resto é sempre URL.
        let loaded = if LOCAL_ART_PROVIDERS.contains(&provider.name()) {
            std::fs::read(src).map_err(|e| (e.to_string(), ArtOutcome::Retry))
        } else if !is_web_url(src) {
            Err((format!("not an http(s) url: {src}"), ArtOutcome::Rejected))
        } else {
            with_retry(|| self.http.get_bytes(src)).await.map_err(|e| {
                let outcome = if is_transient(&e) {
                    ArtOutcome::Retry
                } else {
                    ArtOutcome::Rejected
                };
                (e.to_string(), outcome)
            })
        };
        let bytes = match loaded {
            Ok(b) => b,
            Err((e, outcome)) => {
                tracing::warn!(
                    "metadata: art {} of game {game_id} skipped: {e}",
                    kind.as_str()
                );
                return Ok(outcome);
            }
        };
        let stored = match self.media.store(game_id, kind, &bytes, &ext_of(src)) {
            Ok(s) => s,
            Err(e) => {
                tracing::warn!(
                    "metadata: storing art {} of game {game_id} failed: {e}",
                    kind.as_str()
                );
                return Ok(ArtOutcome::Retry);
            }
        };
        MediaStore::save(&self.db, game_id, kind, provider.name(), &stored)?;
        Ok(ArtOutcome::Stored)
    }

    /// Completa a arte que falta, um tipo de cada vez.
    ///
    /// Para cada jogo e cada tipo sem arte guardada, pergunta aos provedores que servem aquele
    /// tipo e ainda não foram perguntados, na ordem configurada; o primeiro que trouxer a arte
    /// encerra o tipo. Provedor perguntado fica marcado em `art_attempts`, com ou sem resultado,
    /// então ninguém é consultado duas vezes pela mesma arte: esgotados todos, o launcher desiste
    /// e espera a escolha manual. Falha passageira (rede, 5xx, limite, chave ausente, inclusive
    /// no download da arte) não marca nada, para que a busca volte quando a chave entrar. A
    /// arte local (Steam, Xbox) que ainda não está no disco também não marca: a Steam só baixa
    /// o `librarycache` quando o jogo aparece na biblioteca dela. Devolve quantas artes entraram.
    pub async fn backfill_art(&self) -> usize {
        // Duas buscas juntas perguntariam o mesmo provedor duas vezes pela mesma arte.
        self.art_run.run(|| self.backfill_art_once()).await
    }

    async fn backfill_art_once(&self) -> usize {
        let (games, stored, asked, orders) = match (
            Games::list(&self.db),
            ArtAttempts::already_stored(&self.db),
            ArtAttempts::asked(&self.db),
            SourceOrders::load(&self.db),
        ) {
            (Ok(g), Ok(s), Ok(a), Ok(o)) => (g, s, a, o),
            _ => {
                tracing::warn!("arte: leitura do banco falhou; busca adiada");
                return 0;
            }
        };
        // As fontes de arte ligadas, na ordem global (a ordenação é estável: as que não estão
        // na lista ficam como vieram).
        let mut providers: Vec<&Arc<dyn MetadataProvider>> = self
            .providers
            .iter()
            .filter(|p| orders.art.enabled(p.name()))
            .collect();
        providers.sort_by_key(|p| orders.art.rank(p.name()));
        let mut done = 0;
        for game in &games {
            // O que já entrou nesta passada conta junto com o que já estava no banco.
            let mut falta: Vec<ArtKind> = ArtKind::ALL
                .into_iter()
                .filter(|k| !stored.contains(&(game.id, k.as_str().to_string())))
                .collect();
            for provider in providers.iter().copied() {
                let quero: Vec<ArtKind> = falta
                    .iter()
                    .copied()
                    .filter(|k| provider.art().contains(k))
                    .filter(|k| {
                        !asked.contains(&(
                            game.id,
                            k.as_str().to_string(),
                            provider.name().to_string(),
                        ))
                    })
                    .collect();
                if quero.is_empty() {
                    continue;
                }
                let Some(fetched) = self.art_of(game, provider.as_ref()).await else {
                    continue; // falha passageira: nada marcado, tenta de novo depois
                };
                let local = LOCAL_ART_PROVIDERS.contains(&provider.name());
                for kind in quero {
                    let outcome = match fetched.art.iter().find(|(k, _)| *k == kind) {
                        Some((_, src)) => self
                            .store_art(game.id, provider.as_ref(), kind, src)
                            .await
                            .unwrap_or(ArtOutcome::Retry),
                        None if local => ArtOutcome::Retry, // ler o disco de novo é barato
                        None => ArtOutcome::Rejected,
                    };
                    if outcome == ArtOutcome::Stored {
                        done += 1;
                        falta.retain(|k| *k != kind);
                    }
                    if outcome == ArtOutcome::Retry {
                        continue;
                    }
                    if let Err(e) = ArtAttempts::mark(
                        &self.db,
                        game.id,
                        kind,
                        provider.name(),
                        self.clock.now(),
                    ) {
                        tracing::warn!("arte: marca do jogo {} não gravada: {e}", game.id);
                    }
                }
            }
        }
        done
    }

    /// A arte que este provedor tem para o jogo. `None` quando a consulta falhou de um jeito
    /// que pode passar (rede, 5xx, limite, chave ausente) — aí nada é marcado como tentado.
    async fn art_of(&self, game: &Game, provider: &dyn MetadataProvider) -> Option<Fetched> {
        let searched = crate::platform::search_game(game);
        let game = &*searched;
        let overrides = Games::overrides(&self.db, game.id).ok()?;
        let pick = cross_pick(game, &overrides);
        // Jogo de emulador: o SteamGridDB busca pelo nome que o IGDB achou, se já achou.
        let identity = (game.source == SourceId::Emulator && provider.name() == STEAMGRIDDB)
            .then(|| Identity::parse(overrides.get(MATCH_KEY)?))
            .flatten();
        let decision = match self.decision(game, provider, pick.as_ref(), identity.as_ref()).await {
            Ok(d) => d,
            Err(e) => {
                if !matches!(e, ProviderError::NoCredentials) {
                    tracing::warn!("arte: {} falhou no jogo {}: {e}", provider.name(), game.id);
                }
                return None;
            }
        };
        // Sem candidato claro, o provedor não tem o que oferecer: conta como tentado.
        let Decision::Apply(cand) = decision else {
            return Some(Fetched::default());
        };
        match with_retry(|| provider.fetch(&cand)).await {
            Ok(f) => Some(f),
            Err(e) => {
                tracing::warn!("arte: {} falhou no jogo {}: {e}", provider.name(), game.id);
                None
            }
        }
    }

    /// Todos os candidatos de todos os provedores, do mais para o menos confiável.
    pub async fn candidates(&self, game_id: i64, query: Option<&str>) -> Result<Vec<Candidate>, QueueError> {
        let game = Games::get(&self.db, game_id)?.ok_or(QueueError::NotFound)?;
        let mut game = crate::platform::search_game(&game).into_owned();
        // "Buscar por outro nome" da Análise manual.
        if let Some(q) = query {
            game.name = q.to_string();
        }
        let orders = SourceOrders::load(&self.db)?;
        let mut all = Vec::new();
        for provider in &self.providers {
            if orders.skips(provider.name()) {
                continue;
            }
            match with_retry(|| provider.find(&game)).await {
                Ok(c) => all.extend(c),
                Err(ProviderError::NoCredentials) => {}
                Err(e) => tracing::warn!(
                    "metadata: {} find failed for game {game_id}: {e}",
                    provider.name()
                ),
            }
        }
        all.sort_by(|a, b| b.confidence.total_cmp(&a.confidence));
        Ok(all)
    }

    /// O que `provider` traria para o jogo, sem gravar nada. Com `pick`, usa esse candidato;
    /// sem ele, só o que a fila aplicaria sozinha. `None`: precisa que o usuário escolha.
    pub async fn preview(
        &self,
        game_id: i64,
        provider: &str,
        pick: Option<&str>,
    ) -> Result<Option<Fetched>, QueueError> {
        let game = Games::get(&self.db, game_id)?.ok_or(QueueError::NotFound)?;
        let game = crate::platform::search_game(&game).into_owned();
        let Some(p) = self.providers.iter().find(|p| p.name() == provider) else {
            return Ok(Some(Fetched::default()));
        };
        let cands = with_retry(|| p.find(&game)).await?;
        let cand = match pick {
            Some(id) => cands.into_iter().find(|c| c.provider_id == id).unwrap_or_else(|| Candidate {
                provider: p.name(),
                provider_id: id.to_string(),
                name: game.name.clone(),
                year: None,
                cover_url: None,
                confidence: 1.0,
            }),
            None => match decide(cands) {
                Decision::Apply(c) => c,
                Decision::Confirm(_) => return Ok(None),
                Decision::Nothing => return Ok(Some(Fetched::default())),
            },
        };
        Ok(Some(with_retry(|| p.fetch(&cand)).await?))
    }

    /// Aplica o candidato escolhido pelo usuário e marca o jogo como `Done`.
    pub async fn choose(
        &self,
        game_id: i64,
        provider: &str,
        provider_id: &str,
    ) -> Result<(), QueueError> {
        let game = Games::get(&self.db, game_id)?.ok_or(QueueError::NotFound)?;
        let game = crate::platform::search_game(&game).into_owned();
        let p = self
            .providers
            .iter()
            .find(|p| p.name() == provider)
            .ok_or_else(|| QueueError::Provider(ProviderError::Parse("unknown provider".into())))?;
        let found = match with_retry(|| p.find(&game)).await {
            Ok(c) => c.into_iter().find(|c| c.provider_id == provider_id),
            Err(_) => None,
        };
        let cand = found.unwrap_or_else(|| Candidate {
            provider: p.name(),
            provider_id: provider_id.to_string(),
            name: game.name.clone(),
            year: None,
            cover_url: None,
            confidence: 1.0,
        });
        self.apply(game_id, p.as_ref(), &cand, None).await?;
        Games::set_override(&self.db, game_id, PICK_KEY, Some(&format!("{provider}:{provider_id}")))?;
        if game.source == SourceId::Emulator && provider == IGDB {
            Games::set_override(&self.db, game_id, MATCH_KEY, Some(&Identity::of(&cand).encode()))?;
        }
        Games::set_metadata_state(&self.db, game_id, MetadataState::Done)?;
        (self.sink)(CoreEvent::MetadataUpdated { game_id });
        Ok(())
    }

    /// A resposta da Análise manual: guarda o candidato como escolha à mão (no jogo de emulador, o
    /// do IGDB vira a identidade que o SteamGridDB usa) e devolve o jogo à fila, que baixa texto e
    /// arte pelas preferências. Quem chama roda a fila.
    pub fn confirm(
        &self,
        game_id: i64,
        provider: &str,
        provider_id: &str,
        name: &str,
        year: Option<i32>,
    ) -> Result<(), QueueError> {
        let game = Games::get(&self.db, game_id)?.ok_or(QueueError::NotFound)?;
        if !self.providers.iter().any(|p| p.name() == provider) {
            return Err(QueueError::Provider(ProviderError::Parse("unknown provider".into())));
        }
        Games::set_override(&self.db, game_id, PICK_KEY, Some(&format!("{provider}:{provider_id}")))?;
        if game.source == SourceId::Emulator && provider == IGDB {
            let identity = Identity { name: name.to_string(), year };
            Games::set_override(&self.db, game_id, MATCH_KEY, Some(&identity.encode()))?;
        }
        Games::set_metadata_state(&self.db, game_id, MetadataState::Pending)?;
        (self.sink)(CoreEvent::LibraryChanged);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::collections::VecDeque;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use async_trait::async_trait;

    use super::*;
    use crate::clock::FakeClock;
    use crate::events::CoreEvent;
    use crate::library::{Game, Games, MetadataState, Settings};
    use crate::metadata::{ArtKind, Candidate, Fetched, Field, MetadataStore, ProviderError};
    use crate::sources::{ImportedGame, LaunchSpec, SourceId};

    type FindResult = Result<Vec<Candidate>, ProviderError>;
    type FetchResult = Result<Fetched, ProviderError>;

    struct Fake {
        name: &'static str,
        arts: &'static [ArtKind],
        find: Mutex<VecDeque<FindResult>>,
        fetch: Mutex<VecDeque<FetchResult>>,
        find_calls: Mutex<usize>,
        fetched_ids: Mutex<Vec<String>>,
    }

    impl Fake {
        fn new(name: &'static str, find: Vec<FindResult>, fetch: Vec<FetchResult>) -> Arc<Fake> {
            Fake::with_art(name, &[], find, fetch)
        }

        /// Como `new`, mas declarando os tipos de arte que o provedor serve: é por essa lista
        /// que `backfill_art` decide a quem perguntar.
        fn with_art(
            name: &'static str,
            arts: &'static [ArtKind],
            find: Vec<FindResult>,
            fetch: Vec<FetchResult>,
        ) -> Arc<Fake> {
            Arc::new(Fake {
                name,
                arts,
                find: Mutex::new(find.into()),
                fetch: Mutex::new(fetch.into()),
                find_calls: Mutex::new(0),
                fetched_ids: Mutex::new(Vec::new()),
            })
        }
    }

    #[async_trait]
    impl MetadataProvider for Fake {
        fn name(&self) -> &'static str {
            self.name
        }
        fn fields(&self) -> &'static [Field] {
            &[Field::Description]
        }
        fn art(&self) -> &'static [ArtKind] {
            self.arts
        }
        async fn find(&self, _game: &Game) -> Result<Vec<Candidate>, ProviderError> {
            *self.find_calls.lock().unwrap() += 1;
            self.find.lock().unwrap().pop_front().unwrap_or(Ok(vec![]))
        }
        async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError> {
            self.fetched_ids.lock().unwrap().push(c.provider_id.clone());
            self.fetch
                .lock()
                .unwrap()
                .pop_front()
                .unwrap_or(Ok(Fetched::default()))
        }
    }

    fn cand(provider: &'static str, id: &str, confidence: f32) -> Candidate {
        Candidate {
            provider,
            provider_id: id.into(),
            name: "Halo".into(),
            year: None,
            cover_url: None,
            confidence,
        }
    }

    fn text(s: &str) -> Fetched {
        Fetched {
            text: vec![(Field::Description, s.into())],
            ..Default::default()
        }
    }

    struct Env {
        db: Arc<Db>,
        id: i64,
        events: Arc<Mutex<Vec<CoreEvent>>>,
        queue: MetadataQueue,
        _dir: tempfile::TempDir,
    }

    fn env(providers: Vec<Arc<Fake>>) -> Env {
        let g = ImportedGame {
            source: SourceId::Steam,
            source_id: "1".into(),
            name: "Halo".into(),
            install_dir: "C:/Halo".into(),
            launch: LaunchSpec::Uri {
                uri: "steam://run/1".into(),
            },
        };
        env_with(g, providers.into_iter().map(|p| p as Arc<dyn MetadataProvider>).collect())
    }

    fn env_with(g: ImportedGame, providers: Vec<Arc<dyn MetadataProvider>>) -> Env {
        let db = Arc::new(Db::open_in_memory().unwrap());
        let source = g.source;
        Games::reconcile(&db, &FakeClock::new(1), source, &[g]).unwrap();
        let id = Games::list(&db).unwrap()[0].id;
        let dir = tempfile::tempdir().unwrap();
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let sink: EventSink = Arc::new(move |e| ev.lock().unwrap().push(e));
        let queue = MetadataQueue::new(
            db.clone(),
            providers,
            Arc::new(MediaCache::new(dir.path().to_path_buf())),
            Arc::new(Http::new(Duration::ZERO)),
            Arc::new(FakeClock::new(1000)),
            sink,
        );
        Env {
            db,
            id,
            events,
            queue,
            _dir: dir,
        }
    }

    /// Servidor que entrega `/icone.jpg`: o provedor de rede precisa de uma URL de verdade,
    /// porque só a arte do `steam_local` é lida do disco.
    async fn icon_server() -> wiremock::MockServer {
        let server = wiremock::MockServer::start().await;
        wiremock::Mock::given(wiremock::matchers::method("GET"))
            .and(wiremock::matchers::path("/icone.jpg"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_bytes(b"icone".to_vec()))
            .mount(&server)
            .await;
        server
    }

    /// Os eventos do núcleo, sem os avisos de andamento da fila (testados à parte).
    fn events(e: &Env) -> Vec<CoreEvent> {
        let all = e.events.lock().unwrap().clone();
        all.into_iter()
            .filter(|ev| *ev != CoreEvent::MetadataQueueChanged)
            .collect()
    }

    fn state(e: &Env) -> MetadataState {
        Games::get(&e.db, e.id).unwrap().unwrap().metadata_state
    }

    /// A ROM `tales_abyss_disc1` de PS2, com o IGDB falso na frente (a ordem da lista é a do
    /// núcleo: SteamGridDB antes do IGDB) e o SteamGridDB de verdade contra `server`.
    fn emulator_env(igdb: Arc<Fake>, server: &wiremock::MockServer) -> Env {
        let creds = crate::sys::credentials::MemoryCredentials::default();
        crate::sys::credentials::Credentials::set(&creds, crate::sys::credentials::KEY_STEAMGRIDDB, "k").unwrap();
        let sgdb = crate::metadata::SteamGridDb::new(
            Arc::new(Http::new(Duration::ZERO)),
            Arc::new(creds),
            server.uri(),
        );
        let g = ImportedGame {
            source: SourceId::Emulator,
            source_id: "rom1".into(),
            name: "tales_abyss_disc1".into(),
            install_dir: "C:/roms".into(),
            launch: LaunchSpec::Emulator {
                rom: "C:/roms/tales_abyss_disc1.iso".into(),
                profile: None,
                platform: "ps2".into(),
                discs: vec![],
            },
        };
        env_with(g, vec![Arc::new(sgdb), igdb])
    }

    fn abyss(id: &str, year: i32, confidence: f32) -> Candidate {
        Candidate { name: "Tales of the Abyss".into(), year: Some(year), ..cand("igdb", id, confidence) }
    }

    /// O SteamGridDB responde a busca por `name` com `found` (`[id, nome, ano]`) e tem uma capa
    /// para cada id.
    async fn sgdb_search(server: &wiremock::MockServer, name: &str, found: &[(i64, &str, i32)]) {
        use wiremock::matchers::{method, path};
        let games: Vec<_> = found
            .iter()
            .map(|(id, n, y)| serde_json::json!({"id": id, "name": n, "release_date": (y - 1970) as i64 * 31_557_600 + 86_400 * 200}))
            .collect();
        wiremock::Mock::given(method("GET"))
            .and(path(format!("/search/autocomplete/{}", name.replace(' ', "%20"))))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(serde_json::json!({"data": games})))
            .mount(server)
            .await;
        for (id, ..) in found {
            let image = serde_json::json!({"data": [{"url": format!("{}/capa{id}.jpg", server.uri())}]});
            wiremock::Mock::given(method("GET"))
                .and(path(format!("/grids/game/{id}")))
                .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(image))
                .mount(server)
                .await;
            wiremock::Mock::given(method("GET"))
                .and(path(format!("/capa{id}.jpg")))
                .respond_with(wiremock::ResponseTemplate::new(200).set_body_bytes(b"capa".to_vec()))
                .mount(server)
                .await;
        }
    }

    /// A capa que entrou e de qual provedor (o arquivo diz o id do SteamGridDB).
    fn cover(e: &Env) -> Option<(String, String)> {
        e.db.with(|c| {
            use rusqlite::OptionalExtension;
            c.query_row("SELECT provider, path FROM media WHERE game_id = ?1 AND kind = 'cover'", [e.id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()
        })
        .unwrap()
    }

    /// Plano da análise manual, item 2: o nome do arquivo não acha nada no SteamGridDB, o do IGDB acha.
    #[tokio::test]
    async fn emulator_game_finds_steamgriddb_by_the_igdb_name() {
        let server = wiremock::MockServer::start().await;
        sgdb_search(&server, "Tales of the Abyss", &[(7, "Tales of the Abyss", 2005)]).await;
        let igdb = Fake::new("igdb", vec![Ok(vec![abyss("ps2", 2005, 1.0), abyss("3ds", 2011, 0.9)])], vec![Ok(text("oi"))]);
        let e = emulator_env(igdb, &server);
        assert_eq!(e.queue.process_pending().await, 1);
        assert_eq!(state(&e), MetadataState::Done);
        assert_eq!(Games::overrides(&e.db, e.id).unwrap()[MATCH_KEY], "2005|Tales of the Abyss");
        assert_eq!(cover(&e).unwrap().0, "steamgriddb");
    }

    #[tokio::test]
    async fn two_steamgriddb_games_with_the_igdb_name_are_told_apart_by_year() {
        let server = wiremock::MockServer::start().await;
        sgdb_search(&server, "Tales of the Abyss", &[(8, "Tales of the Abyss", 2011), (7, "Tales of the Abyss", 2005)]).await;
        let igdb = Fake::new("igdb", vec![Ok(vec![abyss("ps2", 2005, 1.0)])], vec![Ok(text("oi"))]);
        let e = emulator_env(igdb, &server);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Done);
        let hits: Vec<String> = server.received_requests().await.unwrap().iter().map(|r| r.url.path().to_string()).collect();
        assert!(hits.contains(&"/grids/game/7".to_string()) && !hits.contains(&"/grids/game/8".to_string()), "{hits:?}");
    }

    /// Sem o jogo no SteamGridDB, ele vai para a análise; o "Sim" da pessoa (`confirm`) fecha a dúvida.
    #[tokio::test]
    async fn emulator_game_without_steamgriddb_match_goes_to_review_until_confirmed() {
        let server = wiremock::MockServer::start().await;
        sgdb_search(&server, "Tales of the Abyss", &[(9, "Tales of Vesperia", 2008)]).await;
        let igdb = Fake::new(
            "igdb",
            vec![Ok(vec![abyss("ps2", 2005, 1.0)])],
            vec![Ok(text("oi")), Ok(text("oi"))],
        );
        let e = emulator_env(igdb.clone(), &server);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::NeedsConfirm);
        assert!(!MetadataStore::text(&e.db, e.id).unwrap().is_empty(), "o texto do IGDB fica");

        e.queue.confirm(e.id, "igdb", "ps2", "Tales of the Abyss", Some(2005)).unwrap();
        assert_eq!(state(&e), MetadataState::Pending);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Done);
        assert_eq!(*igdb.find_calls.lock().unwrap(), 1, "a escolha não busca de novo no IGDB");
        assert_eq!(*igdb.fetched_ids.lock().unwrap(), ["ps2", "ps2"]);
    }

    /// IGDB em dúvida: o SteamGridDB nem busca pelo nome do arquivo, e o jogo vai para a análise.
    #[tokio::test]
    async fn emulator_game_with_igdb_in_doubt_waits_for_the_answer() {
        let server = wiremock::MockServer::start().await;
        let igdb = Fake::new("igdb", vec![Ok(vec![abyss("a", 2005, 1.0), abyss("b", 2006, 1.0)])], vec![]);
        let e = emulator_env(igdb, &server);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::NeedsConfirm);
        assert!(server.received_requests().await.unwrap().is_empty());
        assert!(!Games::overrides(&e.db, e.id).unwrap().contains_key(MATCH_KEY));
    }

    #[tokio::test]
    async fn preview_asks_for_a_candidate_when_unsure_and_writes_nothing() {

        let unsure = vec![cand("fake", "1", 0.80), cand("fake", "2", 0.78)];
        let p = Fake::new("fake", vec![Ok(unsure)], vec![Ok(text("oi"))]);
        let e = env(vec![p.clone()]);
        assert!(e.queue.preview(e.id, "fake", None).await.unwrap().is_none());
        let got = e.queue.preview(e.id, "fake", Some("2")).await.unwrap().unwrap();
        assert_eq!(got.text, vec![(Field::Description, "oi".to_string())]);
        assert_eq!(*p.fetched_ids.lock().unwrap(), ["2"]);
        assert!(MetadataStore::text(&e.db, e.id).unwrap().is_empty());
        let none = e.queue.preview(e.id, "outro", None).await.unwrap().unwrap();
        assert!(none.text.is_empty());
    }

    #[tokio::test]
    async fn applies_clear_match_and_marks_done() {
        let p = Fake::new(
            "fake",
            vec![Ok(vec![cand("fake", "1", 1.0)])],
            vec![Ok(text("oi"))],
        );
        let e = env(vec![p]);
        assert_eq!(e.queue.process_pending().await, 1);
        assert_eq!(state(&e), MetadataState::Done);
        assert_eq!(
            MetadataStore::text(&e.db, e.id).unwrap()[&Field::Description],
            "oi"
        );
        assert_eq!(
            events(&e),
            vec![CoreEvent::MetadataUpdated { game_id: e.id }]
        );
    }

    fn titled(name: &str) -> Fetched {
        Fetched { text: vec![(Field::Name, name.into()), (Field::Description, "oi".into())], ..Default::default() }
    }

    /// O nome do jogo passa a ser o título da fonte; o nome importado (identidade) não muda, e o de
    /// ordenação acompanha.
    #[tokio::test]
    async fn the_queue_names_the_game_after_the_source() {
        let p = Fake::new("fake", vec![Ok(vec![cand("fake", "1", 1.0)])], vec![Ok(titled("Halo: Combat Evolved"))]);
        let e = env(vec![p]);
        assert_eq!(e.queue.process_pending().await, 1);
        let g = Games::get(&e.db, e.id).unwrap().unwrap();
        assert_eq!((g.name.as_str(), g.sort_name.as_str()), ("Halo: Combat Evolved", "Halo: Combat Evolved"));
        assert_eq!(Games::imported_name(&e.db, e.id).unwrap().as_deref(), Some("Halo"));
        assert_eq!(Games::list(&e.db).unwrap()[0].name, "Halo: Combat Evolved");
    }

    /// Nome (e ordenação) editados à mão ficam; o título da fonte continua guardado para o "original".
    #[tokio::test]
    async fn a_name_edited_by_hand_is_not_overwritten_by_the_queue() {
        let p = Fake::new("fake", vec![Ok(vec![cand("fake", "1", 1.0)])], vec![Ok(titled("Halo: Combat Evolved"))]);
        let e = env(vec![p]);
        Games::set_override(&e.db, e.id, "name", Some("Meu Halo")).unwrap();
        Games::set_override(&e.db, e.id, "sort_name", Some("Halo 1")).unwrap();
        assert_eq!(e.queue.process_pending().await, 1);
        let g = Games::get(&e.db, e.id).unwrap().unwrap();
        assert_eq!((g.name.as_str(), g.sort_name.as_str()), ("Meu Halo", "Halo 1"));
        assert_eq!(MetadataStore::names(&e.db, Some(e.id)).unwrap()[&e.id], "Halo: Combat Evolved");
    }

    /// Jogo já `done` nunca mais passa pela fila; o ícone que faltava entra pelo backfill.
    #[tokio::test]
    async fn backfill_gets_the_icon_of_a_finished_game() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("icone.jpg");
        std::fs::write(&file, b"nem sempre um jpg").unwrap();
        let fetched = Fetched {
            art: vec![(ArtKind::Icon, file.to_string_lossy().into_owned())],
            ..Default::default()
        };
        let p = Fake::with_art(
            "steam_local",
            &[ArtKind::Icon],
            vec![Ok(vec![cand("steam_local", "1", 1.0)])],
            vec![Ok(fetched)],
        );
        let e = env(vec![p.clone()]);
        Games::set_metadata_state_if_pending(&e.db, e.id, MetadataState::Done, || true).unwrap();
        assert_eq!(e.queue.process_pending().await, 0, "a fila ignora done");

        assert_eq!(e.queue.backfill_art().await, 1);
        let m = crate::media::MediaStore::best(&e.db, e.id, ArtKind::Icon)
            .unwrap()
            .unwrap();
        assert!(m.path.is_file());
        let perguntas = *p.find_calls.lock().unwrap();
        assert_eq!(
            e.queue.backfill_art().await,
            0,
            "quem já tem ícone não é buscado de novo"
        );
        assert_eq!(
            *p.find_calls.lock().unwrap(),
            perguntas,
            "o provedor nem chega a ser consultado"
        );
    }

    /// O segundo provedor traz o que o primeiro não tinha, e nenhum dos dois é perguntado
    /// de novo pelo mesmo tipo: esgotada a lista, o launcher desiste e espera a escolha manual.
    #[tokio::test]
    async fn backfill_falls_through_to_the_next_provider_and_then_gives_up() {
        let server = icon_server().await;
        let vazio = Fake::with_art(
            "steamgriddb",
            &[ArtKind::Icon],
            vec![Ok(vec![cand("steamgriddb", "1", 1.0)])],
            vec![Ok(Fetched::default())],
        );
        let tem = Fake::with_art(
            "igdb",
            &[ArtKind::Icon],
            vec![Ok(vec![cand("igdb", "1", 1.0)])],
            vec![Ok(Fetched {
                art: vec![(ArtKind::Icon, format!("{}/icone.jpg", server.uri()))],
                ..Default::default()
            })],
        );
        let e = env(vec![vazio.clone(), tem.clone()]);

        assert_eq!(e.queue.backfill_art().await, 1, "o segundo trouxe o ícone");
        assert_eq!(*vazio.find_calls.lock().unwrap(), 1);
        assert_eq!(*tem.find_calls.lock().unwrap(), 1);

        assert_eq!(e.queue.backfill_art().await, 0);
        assert_eq!(
            (
                *vazio.find_calls.lock().unwrap(),
                *tem.find_calls.lock().unwrap()
            ),
            (1, 1),
            "ninguém é perguntado duas vezes pela mesma arte"
        );
    }

    /// Falha passageira (aqui, chave ausente) não marca nada: quando a chave entrar, a busca
    /// acontece de verdade.
    #[tokio::test]
    async fn backfill_retries_after_a_missing_key() {
        let server = icon_server().await;
        let p = Fake::with_art(
            "steamgriddb",
            &[ArtKind::Icon],
            vec![
                Err(ProviderError::NoCredentials),
                Ok(vec![cand("steamgriddb", "1", 1.0)]),
            ],
            vec![Ok(Fetched {
                art: vec![(ArtKind::Icon, format!("{}/icone.jpg", server.uri()))],
                ..Default::default()
            })],
        );
        let e = env(vec![p]);

        assert_eq!(e.queue.backfill_art().await, 0, "sem chave, nada entra");
        assert_eq!(e.queue.backfill_art().await, 1, "com a chave, entra");
    }

    /// O download da arte falhou de um jeito que passa (aqui, 500): nada fica marcado, e a
    /// próxima busca baixa a arte.
    #[tokio::test]
    async fn backfill_does_not_mark_a_failed_download() {
        let server = wiremock::MockServer::start().await;
        wiremock::Mock::given(wiremock::matchers::path("/icone.jpg"))
            .respond_with(wiremock::ResponseTemplate::new(500))
            .up_to_n_times(MAX_ATTEMPTS as u64)
            .mount(&server)
            .await;
        wiremock::Mock::given(wiremock::matchers::path("/icone.jpg"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_bytes(b"icone".to_vec()))
            .mount(&server)
            .await;
        let art = || {
            Ok(Fetched {
                art: vec![(ArtKind::Icon, format!("{}/icone.jpg", server.uri()))],
                ..Default::default()
            })
        };
        let p = Fake::with_art(
            "steamgriddb",
            &[ArtKind::Icon],
            vec![
                Ok(vec![cand("steamgriddb", "1", 1.0)]),
                Ok(vec![cand("steamgriddb", "1", 1.0)]),
            ],
            vec![art(), art()],
        );
        let e = env(vec![p]);

        assert_eq!(e.queue.backfill_art().await, 0, "o servidor falhou");
        assert!(ArtAttempts::asked(&e.db).unwrap().is_empty());
        assert_eq!(e.queue.backfill_art().await, 1, "na volta, a arte entra");
    }

    /// Jogo que já tem capa ganha o banner pela fila; a capa guardada não é trocada nem apagada.
    #[tokio::test]
    async fn backfill_adds_the_banner_and_keeps_the_other_art() {
        let server = wiremock::MockServer::start().await;
        wiremock::Mock::given(wiremock::matchers::path("/banner.jpg"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_bytes(b"banner".to_vec()))
            .expect(1)
            .mount(&server)
            .await;
        let p = Fake::with_art(
            "steamgriddb",
            &[ArtKind::Cover, ArtKind::Banner],
            vec![Ok(vec![cand("steamgriddb", "1", 1.0)])],
            vec![Ok(Fetched {
                art: vec![
                    (ArtKind::Cover, format!("{}/capa-nova.jpg", server.uri())),
                    (ArtKind::Banner, format!("{}/banner.jpg", server.uri())),
                ],
                ..Default::default()
            })],
        );
        let e = env(vec![p]);
        let capa = MediaCache::new(e._dir.path().to_path_buf())
            .store(e.id, ArtKind::Cover, b"capa", "jpg")
            .unwrap();
        crate::media::MediaStore::save(&e.db, e.id, ArtKind::Cover, "steamgriddb", &capa).unwrap();

        assert_eq!(e.queue.backfill_art().await, 1, "só o banner entra");
        let best = |k| crate::media::MediaStore::best(&e.db, e.id, k).unwrap().unwrap().path;
        assert_eq!(best(ArtKind::Cover), capa.path);
        assert!(capa.path.is_file());
        assert!(best(ArtKind::Banner).is_file());
    }

    /// A Steam ainda não baixou a arte do jogo: `steam_local` volta a ser perguntado.
    #[tokio::test]
    async fn backfill_asks_local_art_again_until_the_file_shows_up() {
        let p = Fake::with_art(
            "steam_local",
            &[ArtKind::Icon],
            vec![
                Ok(vec![cand("steam_local", "1", 1.0)]),
                Ok(vec![cand("steam_local", "1", 1.0)]),
            ],
            vec![Ok(Fetched::default()), Ok(Fetched::default())],
        );
        let e = env(vec![p.clone()]);
        e.queue.backfill_art().await;
        e.queue.backfill_art().await;
        assert_eq!(*p.find_calls.lock().unwrap(), 2);
        assert!(ArtAttempts::asked(&e.db).unwrap().is_empty());
    }

    /// Sem rede, só a arte local entrou: o jogo continua `Pending` para o texto vir depois.
    #[tokio::test]
    async fn local_art_alone_while_offline_keeps_pending() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("capa.png");
        std::fs::write(&file, b"capa").unwrap();
        let local = Fake::new(
            "steam_local",
            vec![
                Ok(vec![cand("steam_local", "1", 1.0)]),
                Ok(vec![cand("steam_local", "1", 1.0)]),
            ],
            vec![
                Ok(Fetched {
                    art: vec![(ArtKind::Cover, file.to_string_lossy().into_owned())],
                    ..Default::default()
                }),
                Ok(Fetched::default()),
            ],
        );
        let offline = || Err(ProviderError::Network("sem rede".into()));
        let igdb = Fake::new(
            "igdb",
            vec![
                offline(),
                offline(),
                offline(),
                Ok(vec![cand("igdb", "1", 1.0)]),
            ],
            vec![Ok(text("oi"))],
        );
        let e = env(vec![local, igdb]);
        assert_eq!(e.queue.process_pending().await, 1, "a capa entrou");
        assert_eq!(state(&e), MetadataState::Pending);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Done);
        assert_eq!(
            MetadataStore::text(&e.db, e.id).unwrap()[&Field::Description],
            "oi"
        );
    }

    /// O IGDB gravou o texto, mas a loja respondeu 429: sem a nota dela o jogo não fecha.
    #[tokio::test(start_paused = true)]
    async fn text_saved_but_a_store_rate_limited_keeps_pending() {
        let igdb = Fake::new(
            "igdb",
            vec![Ok(vec![cand("igdb", "1", 1.0)]), Ok(vec![cand("igdb", "1", 1.0)])],
            vec![Ok(text("oi")), Ok(text("oi"))],
        );
        let limited = || Err(ProviderError::RateLimited { retry_after: None });
        let store = Fake::new(
            "steam_store",
            vec![limited(), limited(), limited(), Ok(vec![cand("steam_store", "1", 1.0)])],
            vec![Ok(text("nota"))],
        );
        let e = env(vec![igdb, store]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Pending);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Done);
    }

    #[tokio::test]
    async fn long_retry_after_gives_up_at_once() {
        let calls = Mutex::new(0);
        let r: Result<(), _> = with_retry(|| {
            *calls.lock().unwrap() += 1;
            async {
                Err(ProviderError::RateLimited {
                    retry_after: Some(3600),
                })
            }
        })
        .await;
        assert!(matches!(r, Err(ProviderError::RateLimited { .. })));
        assert_eq!(*calls.lock().unwrap(), 1);
    }

    #[tokio::test]
    async fn applies_local_art_from_disk() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("capa.png");
        std::fs::write(&file, b"not really a png").unwrap();
        let fetched = Fetched {
            art: vec![(ArtKind::Background, file.to_string_lossy().into_owned())],
            ..Default::default()
        };
        let p = Fake::new(
            "steam_local",
            vec![Ok(vec![cand("steam_local", "1", 1.0)])],
            vec![Ok(fetched)],
        );
        let e = env(vec![p]);
        e.queue.process_pending().await;
        let m = crate::media::MediaStore::best(&e.db, e.id, ArtKind::Background)
            .unwrap()
            .unwrap();
        assert!(m.path.is_file());
        assert_eq!(m.path.extension().unwrap(), "png");
        assert_eq!(
            state(&e),
            MetadataState::Done,
            "arte sem texto conta como aplicada"
        );
    }

    #[tokio::test]
    async fn other_providers_never_read_local_files() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("capa.png");
        std::fs::write(&file, b"segredo local").unwrap();
        let fetched = Fetched {
            art: vec![(ArtKind::Cover, file.to_string_lossy().into_owned())],
            ..Default::default()
        };
        let p = Fake::new(
            "fake",
            vec![Ok(vec![cand("fake", "1", 1.0)])],
            vec![Ok(fetched)],
        );
        let e = env(vec![p]);
        e.queue.process_pending().await;
        assert!(
            crate::media::MediaStore::best(&e.db, e.id, ArtKind::Cover)
                .unwrap()
                .is_none()
        );
        assert_eq!(state(&e), MetadataState::None);
    }

    /// Provedor que, durante a busca, faz o que o usuário faria em paralelo:
    /// escolhe um candidato (estado `Done`).
    struct UserChoosesMeanwhile {
        target: Mutex<Option<(Arc<Db>, i64)>>,
    }

    #[async_trait]
    impl MetadataProvider for UserChoosesMeanwhile {
        fn name(&self) -> &'static str {
            "fake"
        }
        fn fields(&self) -> &'static [Field] {
            &[Field::Description]
        }
        fn art(&self) -> &'static [ArtKind] {
            &[]
        }
        async fn find(&self, _game: &Game) -> Result<Vec<Candidate>, ProviderError> {
            if let Some((db, id)) = self.target.lock().unwrap().as_ref() {
                Games::set_metadata_state(db, *id, MetadataState::Done).unwrap();
            }
            Ok(vec![cand("fake", "1", 0.8), cand("fake", "2", 0.7)])
        }
        async fn fetch(&self, _c: &Candidate) -> Result<Fetched, ProviderError> {
            Ok(Fetched::default())
        }
    }

    #[tokio::test]
    async fn queue_does_not_overwrite_a_users_choice() {
        let p = Arc::new(UserChoosesMeanwhile {
            target: Mutex::new(None),
        });
        let mut e = env(vec![]);
        e.queue.providers = vec![p.clone()];
        *p.target.lock().unwrap() = Some((e.db.clone(), e.id));
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Done, "a escolha do usuário fica");
        assert!(events(&e).is_empty());
    }

    #[tokio::test]
    async fn ambiguous_name_needs_confirmation() {
        let p = Fake::new(
            "fake",
            vec![Ok(vec![cand("fake", "1", 0.8), cand("fake", "2", 0.7)])],
            vec![],
        );
        let e = env(vec![p.clone()]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::NeedsConfirm);
        assert!(MetadataStore::text(&e.db, e.id).unwrap().is_empty());
        assert!(p.fetched_ids.lock().unwrap().is_empty());
        assert_eq!(
            events(&e),
            vec![CoreEvent::NeedsConfirmation { game_id: e.id }]
        );
    }

    #[tokio::test]
    async fn no_candidates_marks_none() {
        let e = env(vec![Fake::new("fake", vec![Ok(vec![])], vec![])]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::None);
        assert!(events(&e).is_empty());
    }

    #[tokio::test]
    async fn choose_applies_selected_candidate() {
        let p = Fake::new(
            "fake",
            vec![Ok(vec![cand("fake", "1", 0.8), cand("fake", "2", 0.7)])],
            vec![Ok(text("escolhido"))],
        );
        let e = env(vec![p.clone()]);
        e.queue.choose(e.id, "fake", "2").await.unwrap();
        assert_eq!(*p.fetched_ids.lock().unwrap(), vec!["2".to_string()]);
        assert_eq!(state(&e), MetadataState::Done);
        assert_eq!(
            MetadataStore::text(&e.db, e.id).unwrap()[&Field::Description],
            "escolhido"
        );
        assert_eq!(
            events(&e),
            vec![CoreEvent::MetadataUpdated { game_id: e.id }]
        );
    }

    #[tokio::test]
    async fn choose_unknown_provider_fails() {
        let e = env(vec![Fake::new("fake", vec![], vec![])]);
        let err = e.queue.choose(e.id, "nope", "1").await.unwrap_err();
        assert!(matches!(err, QueueError::Provider(ProviderError::Parse(_))));
    }

    #[tokio::test]
    async fn candidates_merges_providers_by_confidence() {
        let a = Fake::new("a", vec![Ok(vec![cand("a", "1", 0.5)])], vec![]);
        let b = Fake::new(
            "b",
            vec![Ok(vec![cand("b", "2", 0.9), cand("b", "3", 0.1)])],
            vec![],
        );
        let e = env(vec![a, b]);
        let ids: Vec<String> = e
            .queue
            .candidates(e.id, None)
            .await
            .unwrap()
            .into_iter()
            .map(|c| c.provider_id)
            .collect();
        assert_eq!(ids, vec!["2", "1", "3"]);
        assert!(matches!(
            e.queue.candidates(9999, None).await,
            Err(QueueError::NotFound)
        ));
    }

    #[tokio::test]
    async fn retries_rate_limited_then_succeeds() {
        let rl = || {
            Err(ProviderError::RateLimited {
                retry_after: Some(0),
            })
        };
        let p = Fake::new(
            "fake",
            vec![rl(), rl(), Ok(vec![cand("fake", "1", 1.0)])],
            vec![Ok(text("ok"))],
        );
        let e = env(vec![p.clone()]);
        e.queue.process_pending().await;
        assert_eq!(*p.find_calls.lock().unwrap(), 3);
        assert_eq!(state(&e), MetadataState::Done);
    }

    #[tokio::test]
    async fn rate_limited_after_retries_keeps_pending() {
        let rl = || {
            Err(ProviderError::RateLimited {
                retry_after: Some(0),
            })
        };
        let p = Fake::new(
            "fake",
            vec![rl(), rl(), rl(), Ok(vec![cand("fake", "1", 1.0)])],
            vec![],
        );
        let e = env(vec![p.clone()]);
        e.queue.process_pending().await;
        assert_eq!(*p.find_calls.lock().unwrap(), 3);
        assert_eq!(
            state(&e),
            MetadataState::Pending,
            "tenta de novo na próxima atualização"
        );
        assert!(events(&e).is_empty());
    }

    #[tokio::test(start_paused = true)]
    async fn network_failure_keeps_pending() {
        let net = || Err(ProviderError::Network("sem rede".into()));
        let p = Fake::new("fake", vec![net(), net(), net()], vec![]);
        let e = env(vec![p.clone()]);
        assert_eq!(e.queue.process_pending().await, 0);
        assert_eq!(*p.find_calls.lock().unwrap(), 3);
        assert_eq!(state(&e), MetadataState::Pending);
    }

    /// Sem rede, o provedor sai da rodada depois de 3 jogos seguidos falhando, e todos ficam `Pending`.
    #[tokio::test(start_paused = true)]
    async fn a_provider_that_keeps_failing_is_skipped_for_the_rest_of_the_round() {
        let net = || Err(ProviderError::Network("sem rede".into()));
        let p = Fake::new("fake", (0..15).map(|_| net()).collect(), vec![]);
        let e = env(vec![p.clone()]);
        let games: Vec<ImportedGame> = (1..=5)
            .map(|i| ImportedGame {
                source: SourceId::Steam,
                source_id: i.to_string(),
                name: format!("Jogo {i}"),
                install_dir: "C:/J".into(),
                launch: LaunchSpec::Uri { uri: format!("steam://run/{i}") },
            })
            .collect();
        Games::reconcile(&e.db, &FakeClock::new(1), SourceId::Steam, &games).unwrap();
        assert_eq!(e.queue.process_pending().await, 0);
        assert_eq!(*p.find_calls.lock().unwrap(), 9, "3 jogos x 3 tentativas, depois pula");
        let all = Games::list(&e.db).unwrap();
        assert_eq!(all.len(), 5);
        assert!(all.iter().all(|g| g.metadata_state == MetadataState::Pending));
    }

    #[tokio::test(start_paused = true)]
    async fn server_error_on_fetch_keeps_pending() {
        let p = Fake::new(
            "fake",
            vec![Ok(vec![cand("fake", "1", 1.0)])],
            vec![
                Err(ProviderError::Http(503)),
                Err(ProviderError::Http(503)),
                Err(ProviderError::Http(503)),
            ],
        );
        let e = env(vec![p]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Pending);
    }

    #[tokio::test]
    async fn only_missing_credentials_keeps_pending() {
        let a = Fake::new("a", vec![Err(ProviderError::NoCredentials)], vec![]);
        let b = Fake::new("b", vec![Ok(vec![])], vec![]);
        let e = env(vec![a, b]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Pending);
    }

    #[tokio::test]
    async fn non_retryable_error_marks_none() {
        let a = Fake::new(
            "a",
            vec![Err(ProviderError::Parse("quebrado".into()))],
            vec![],
        );
        let b = Fake::new("b", vec![Err(ProviderError::Http(404))], vec![]);
        let e = env(vec![a, b]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::None);
    }

    #[tokio::test]
    async fn empty_fetch_is_not_done() {
        let p = Fake::new(
            "fake",
            vec![Ok(vec![cand("fake", "1", 1.0)])],
            vec![Ok(Fetched::default())],
        );
        let e = env(vec![p]);
        assert_eq!(e.queue.process_pending().await, 0);
        assert_eq!(state(&e), MetadataState::None);
        assert!(events(&e).is_empty());
    }

    #[tokio::test]
    async fn confirmation_wins_over_retryable_failure() {
        let a = Fake::new("a", vec![Err(ProviderError::NoCredentials)], vec![]);
        let b = Fake::new("b", vec![Ok(vec![cand("b", "1", 0.8)])], vec![]);
        let e = env(vec![a, b]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::NeedsConfirm);
    }

    #[tokio::test]
    async fn missing_credentials_is_skipped() {
        let a = Fake::new("a", vec![Err(ProviderError::NoCredentials)], vec![]);
        let b = Fake::new(
            "b",
            vec![Ok(vec![cand("b", "1", 1.0)])],
            vec![Ok(text("b"))],
        );
        let e = env(vec![a.clone(), b]);
        e.queue.process_pending().await;
        assert_eq!(*a.find_calls.lock().unwrap(), 1);
        assert_eq!(state(&e), MetadataState::Done);
    }

    #[tokio::test]
    async fn failing_provider_does_not_block_others() {
        let a = Fake::new(
            "a",
            vec![Err(ProviderError::Parse("quebrado".into()))],
            vec![],
        );
        let b = Fake::new(
            "b",
            vec![Ok(vec![cand("b", "1", 1.0)])],
            vec![Ok(text("b"))],
        );
        let e = env(vec![a, b]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Done);
        assert_eq!(
            MetadataStore::text(&e.db, e.id).unwrap()[&Field::Description],
            "b"
        );
    }

    #[tokio::test]
    async fn applied_provider_wins_over_confirmation() {
        let a = Fake::new("a", vec![Ok(vec![cand("a", "1", 0.8)])], vec![]);
        let b = Fake::new(
            "b",
            vec![Ok(vec![cand("b", "1", 1.0)])],
            vec![Ok(text("b"))],
        );
        let e = env(vec![a, b]);
        e.queue.process_pending().await;
        assert_eq!(state(&e), MetadataState::Done);
        assert_eq!(
            events(&e),
            vec![CoreEvent::MetadataUpdated { game_id: e.id }]
        );
    }

    /// Fonte desligada nas duas listas nem é consultada.
    #[tokio::test]
    async fn source_off_in_both_lists_is_not_asked() {
        let off = Fake::new("igdb", vec![Ok(vec![cand("igdb", "1", 1.0)])], vec![Ok(text("igdb"))]);
        let on = Fake::new("steam", vec![Ok(vec![cand("steam", "1", 1.0)])], vec![Ok(text("steam"))]);
        let e = env(vec![off.clone(), on]);
        Settings::set(&e.db, crate::metadata::ORDER_TEXT_KEY, "-igdb").unwrap();
        Settings::set(&e.db, crate::metadata::ORDER_ART_KEY, "-igdb").unwrap();
        e.queue.process_pending().await;
        assert_eq!(*off.find_calls.lock().unwrap(), 0);
        assert_eq!(MetadataStore::text(&e.db, e.id).unwrap()[&Field::Description], "steam");
    }

    #[tokio::test]
    async fn candidates_and_reapply_pick_skip_disabled_provider() {
        let off = Fake::new("igdb", vec![Ok(vec![cand("igdb", "1", 1.0)])], vec![Ok(text("igdb"))]);
        let on = Fake::new(
            "steamgriddb",
            vec![Ok(vec![cand("steamgriddb", "2", 1.0)]), Ok(vec![cand("steamgriddb", "2", 1.0)])],
            vec![Ok(text("sgdb"))],
        );
        let e = env(vec![off.clone(), on]);
        Settings::set(&e.db, crate::metadata::ORDER_TEXT_KEY, "-igdb").unwrap();
        Settings::set(&e.db, crate::metadata::ORDER_ART_KEY, "-igdb").unwrap();
        Games::set_override(&e.db, e.id, PICK_KEY, Some("igdb:1")).unwrap();

        let cands = e.queue.candidates(e.id, None).await.unwrap();
        assert_eq!(cands.len(), 1);
        assert_eq!(cands[0].provider, "steamgriddb");
        assert_eq!(*off.find_calls.lock().unwrap(), 0);

        e.queue.process_pending().await;
        assert_eq!(*off.find_calls.lock().unwrap(), 0);
        assert!(off.fetched_ids.lock().unwrap().is_empty());
        assert_eq!(MetadataStore::text(&e.db, e.id).unwrap()[&Field::Description], "sgdb");
    }

    #[tokio::test]
    async fn text_only_source_off_in_text_is_not_asked() {
        let off = Fake::new("gog", vec![Ok(vec![cand("gog", "1", 1.0)])], vec![Ok(text("gog"))]);
        let e = env(vec![off.clone()]);
        Settings::set(&e.db, crate::metadata::ORDER_TEXT_KEY, "-gog").unwrap();
        e.queue.process_pending().await;
        assert_eq!(*off.find_calls.lock().unwrap(), 0);
    }

    #[tokio::test]
    async fn art_off_drops_art_but_keeps_text() {
        let server = icon_server().await;
        let both = || Fetched {
            text: vec![(Field::Description, "oi".into())],
            art: vec![(ArtKind::Icon, format!("{}/icone.jpg", server.uri()))],
            ..Default::default()
        };
        let icon = |e: &Env| crate::media::MediaStore::best(&e.db, e.id, ArtKind::Icon).unwrap().is_some();
        for (art_order, stored) in [("", true), ("-igdb", false)] {
            let p = Fake::new("igdb", vec![Ok(vec![cand("igdb", "1", 1.0)])], vec![Ok(both())]);
            let e = env(vec![p]);
            Settings::set(&e.db, crate::metadata::ORDER_ART_KEY, art_order).unwrap();
            e.queue.process_pending().await;
            assert_eq!(icon(&e), stored, "ordem de arte {art_order:?}");
            assert_eq!(MetadataStore::text(&e.db, e.id).unwrap()[&Field::Description], "oi");
        }
    }

    #[tokio::test]
    async fn backfill_follows_the_global_art_order() {
        let server = icon_server().await;
        let art = || {
            Ok(Fetched {
                art: vec![(ArtKind::Icon, format!("{}/icone.jpg", server.uri()))],
                ..Default::default()
            })
        };
        let sgdb = Fake::with_art("steamgriddb", &[ArtKind::Icon], vec![Ok(vec![cand("steamgriddb", "1", 1.0)])], vec![art()]);
        let igdb = Fake::with_art("igdb", &[ArtKind::Icon], vec![Ok(vec![cand("igdb", "1", 1.0)])], vec![art()]);
        let e = env(vec![sgdb.clone(), igdb.clone()]);
        Settings::set(&e.db, crate::metadata::ORDER_ART_KEY, "igdb,steamgriddb").unwrap();
        assert_eq!(e.queue.backfill_art().await, 1);
        assert_eq!(*igdb.find_calls.lock().unwrap(), 1, "o IGDB é o primeiro da lista");
        assert_eq!(*sgdb.find_calls.lock().unwrap(), 0, "o ícone já entrou: o resto nem é perguntado");

        let off = Fake::with_art("igdb", &[ArtKind::Icon], vec![], vec![]);
        let e = env(vec![off.clone()]);
        Settings::set(&e.db, crate::metadata::ORDER_ART_KEY, "-igdb").unwrap();
        assert_eq!(e.queue.backfill_art().await, 0);
        assert_eq!(*off.find_calls.lock().unwrap(), 0);
    }

    #[tokio::test]
    async fn applies_official_screenshots_and_counts_as_saved() {
        let fetched = Fetched {
            screenshots: vec!["https://x.test/a.jpg".into(), "https://x.test/b.jpg".into()],
            ..Default::default()
        };
        let p = Fake::new(
            "fake",
            vec![Ok(vec![cand("fake", "1", 1.0)])],
            vec![Ok(fetched)],
        );
        let e = env(vec![p]);
        e.queue.process_pending().await;
        let shots = crate::media::ScreenshotStore::list(&e.db, e.id).unwrap();
        let urls: Vec<_> = shots.iter().map(|s| s.url.as_str()).collect();
        assert_eq!(urls, ["https://x.test/a.jpg", "https://x.test/b.jpg"]);
        assert_eq!(shots[0].provider, "fake");
        assert_eq!(
            state(&e),
            MetadataState::Done,
            "só capturas contam como aplicado"
        );
    }
    /// Põe jogos "J2".."Jn" na biblioteca ao lado do "Halo" que o `env` já criou.
    fn add_games(e: &Env, n: usize) {
        let mut all = vec![ImportedGame {
            source: SourceId::Steam,
            source_id: "1".into(),
            name: "Halo".into(),
            install_dir: "C:/Halo".into(),
            launch: LaunchSpec::Uri { uri: "steam://run/1".into() },
        }];
        for i in 2..=n {
            all.push(ImportedGame {
                source: SourceId::Steam,
                source_id: i.to_string(),
                name: format!("J{i}"),
                install_dir: format!("C:/J{i}").into(),
                launch: LaunchSpec::Uri { uri: format!("steam://run/{i}") },
            });
        }
        Games::reconcile(&e.db, &FakeClock::new(1), SourceId::Steam, &all).unwrap();
    }

    fn queue_events(e: &Env) -> usize {
        e.events
            .lock()
            .unwrap()
            .iter()
            .filter(|ev| **ev == CoreEvent::MetadataQueueChanged)
            .count()
    }

    #[tokio::test]
    async fn snapshot_shows_the_next_five_before_the_run() {
        let e = env(vec![]);
        add_games(&e, 8);
        let s = e.queue.snapshot().unwrap();
        assert!(s.recent.is_empty() && s.current.is_none());
        assert_eq!(s.pending, 8);
        let names: Vec<_> = s.upcoming.iter().map(|u| u.name.as_str()).collect();
        assert_eq!(names, ["Halo", "J2", "J3", "J4", "J5"]);
    }

    /// Um "só instalados" não gasta a volta nos comprados que a biblioteca esconde: os à mostra
    /// vêm antes, mesmo com id maior, e o painel mostra essa mesma ordem.
    #[tokio::test]
    async fn the_run_fetches_what_the_library_shows_before_hidden_purchases() {
        use crate::stores::OwnedGame;
        let e = env(vec![]);
        Games::add_owned(
            &e.db,
            &FakeClock::new(1),
            SourceId::Steam,
            &[OwnedGame { source_id: "99".into(), name: "Comprado".into() }],
        )
        .unwrap();
        add_games(&e, 3);
        Settings::set(&e.db, "stores.scope.steam", "installed").unwrap();
        let names = |e: &Env| -> Vec<String> {
            e.queue.snapshot().unwrap().upcoming.into_iter().map(|u| u.name).collect()
        };
        assert_eq!(names(&e), ["Halo", "J2", "J3", "Comprado"]);
        e.queue.process_pending().await;
        let done: Vec<_> = e.queue.snapshot().unwrap().recent.iter().map(|r| r.name.clone()).collect();
        assert_eq!(done, ["Halo", "J2", "J3", "Comprado"]);
    }

    /// "Só instalados": a volta automática pula o comprado; a página dele aberta busca na hora.
    #[tokio::test]
    async fn installed_scope_skips_purchases_until_their_page_opens() {
        use crate::stores::OwnedGame;
        let e = env(vec![]);
        Games::add_owned(&e.db, &FakeClock::new(1), SourceId::Steam, &[OwnedGame { source_id: "99".into(), name: "Comprado".into() }])
            .unwrap();
        add_games(&e, 2);
        assert_eq!(scope_counts(&e.db).unwrap(), ScopeCounts { all: 3, installed: 2 });
        Settings::set(&e.db, SCOPE_KEY, "installed").unwrap();
        let names: Vec<_> = e.queue.snapshot().unwrap().upcoming.into_iter().map(|u| u.name).collect();
        assert_eq!(names, ["Halo", "J2"]);
        e.queue.process_pending().await;
        let owned = Games::list(&e.db).unwrap().into_iter().find(|g| g.name == "Comprado").unwrap();
        assert_eq!(owned.metadata_state, MetadataState::Pending, "fora da volta automática");
        e.queue.process_one(owned.id).await.unwrap();
        assert_ne!(Games::get(&e.db, owned.id).unwrap().unwrap().metadata_state, MetadataState::Pending);

        Settings::set(&e.db, SCOPE_KEY, "all").unwrap();
        Games::add_owned(&e.db, &FakeClock::new(2), SourceId::Steam, &[OwnedGame { source_id: "98".into(), name: "Outro".into() }])
            .unwrap();
        let names: Vec<_> = e.queue.snapshot().unwrap().upcoming.into_iter().map(|u| u.name).collect();
        assert_eq!(names, ["Outro"], "com \"todos\", o comprado entra na volta");
    }

    #[tokio::test]
    async fn snapshot_follows_the_current_game_and_keeps_the_last_five() {
        let e = env(vec![]);
        add_games(&e, 8);
        let games = Games::list(&e.db).unwrap();
        e.queue.progress.lock().unwrap().todo = games[2..].iter().cloned().collect();
        e.queue.next().unwrap();
        let s = e.queue.snapshot().unwrap();
        assert_eq!(s.current.unwrap().name, "J3");
        assert_eq!(s.upcoming.first().unwrap().name, "J4", "os próximos vêm depois do atual");
        assert_eq!(s.pending, 5);
        assert_eq!(queue_events(&e), 1);

        for g in &games[..7] {
            e.queue.finish(g, QueueResult::Done);
        }
        let s = e.queue.snapshot().unwrap();
        assert!(s.current.is_none());
        let done: Vec<_> = s.recent.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(done, ["J3", "J4", "J5", "J6", "J7"], "só os 5 mais novos, do antigo ao novo");
        assert!(s.recent.iter().all(|r| r.result == Some(QueueResult::Done)));
    }

    #[tokio::test]
    async fn a_run_records_each_result_and_announces_each_step() {
        // Halo: sem candidato (sem dados); J2: pedido de confirmação; J3: aplicado.
        let ambiguous = vec![cand("fake", "1", 0.80), cand("fake", "2", 0.78)];
        let p = Fake::new(
            "fake",
            vec![Ok(vec![]), Ok(ambiguous), Ok(vec![cand("fake", "3", 1.0)])],
            vec![Ok(text("oi"))],
        );
        let e = env(vec![p]);
        add_games(&e, 3);
        assert_eq!(e.queue.process_pending().await, 1);
        let s = e.queue.snapshot().unwrap();
        let got: Vec<_> = s.recent.iter().map(|r| (r.name.as_str(), r.result)).collect();
        assert_eq!(
            got,
            [
                ("Halo", Some(QueueResult::NoData)),
                ("J2", Some(QueueResult::NeedsConfirm)),
                ("J3", Some(QueueResult::Done)),
            ]
        );
        assert_eq!(s.pending, 0);
        assert_eq!(queue_events(&e), 6, "um aviso ao começar e outro ao terminar cada jogo");
    }

    #[tokio::test(start_paused = true)]
    async fn a_failure_that_passes_shows_as_error_and_stays_pending() {
        let net = || Err(ProviderError::Network("sem rede".into()));
        let p = Fake::new("fake", vec![net(), net(), net()], vec![]);
        let e = env(vec![p]);
        e.queue.process_pending().await;
        let s = e.queue.snapshot().unwrap();
        assert_eq!(s.recent[0].result, Some(QueueResult::Error));
        assert_eq!(s.pending, 1, "segue pendente e volta como próximo");
        assert_eq!(s.upcoming[0].name, "Halo");
    }

    /// A escolha feita à mão fica guardada: com o jogo de volta à fila (ex.: "Apagar todos os
    /// metadados"), o mesmo candidato volta sem nova busca nem pedido de confirmação.
    #[tokio::test]
    async fn a_hand_pick_is_reapplied_when_the_game_comes_back() {
        let p = Fake::new(
            "fake",
            vec![Ok(vec![cand("fake", "1", 0.8), cand("fake", "2", 0.78)])],
            vec![Ok(text("escolhido")), Ok(text("de novo"))],
        );
        let e = env(vec![p.clone()]);
        e.queue.choose(e.id, "fake", "2").await.unwrap();
        assert_eq!(Games::overrides(&e.db, e.id).unwrap()[PICK_KEY], "fake:2");
        Games::reset_metadata_state(&e.db).unwrap();
        MetadataStore::clear_text(&e.db).unwrap();

        assert_eq!(e.queue.process_pending().await, 1);
        assert_eq!(*p.find_calls.lock().unwrap(), 1, "não busca de novo");
        assert_eq!(*p.fetched_ids.lock().unwrap(), ["2", "2"]);
        assert_eq!(state(&e), MetadataState::Done);
        assert_eq!(MetadataStore::text(&e.db, e.id).unwrap()[&Field::Description], "de novo");
    }

    /// Apagar no meio de uma busca: o jogo em andamento não se marca `Done` (o texto dele pode ter
    /// sido apagado) e segue pendente para a próxima volta.
    #[tokio::test]
    async fn invalidate_blocks_the_final_state_of_a_game_in_flight() {
        let e = env(vec![]);
        let epoch = e.queue.epoch.load(Ordering::SeqCst);
        e.queue.invalidate();
        assert!(!e.queue.settle(e.id, MetadataState::Done, epoch).unwrap());
        assert_eq!(state(&e), MetadataState::Pending);
        assert!(e.queue.settle(e.id, MetadataState::Done, epoch + 1).unwrap());
    }

    /// Um pedido que chega com a volta rodando não se perde: a volta roda de novo, e quem pediu
    /// sai na hora.
    #[tokio::test]
    async fn a_request_during_a_run_makes_the_run_go_again() {
        use std::sync::atomic::AtomicUsize;
        let flight = SingleFlight::default();
        let calls = AtomicUsize::new(0);
        let gate = tokio::sync::Notify::new();
        let first = flight.run(|| async {
            if calls.fetch_add(1, Ordering::SeqCst) == 0 {
                gate.notified().await;
            }
            1
        });
        let second = async {
            tokio::task::yield_now().await;
            let n = flight.run(|| async { 99 }).await;
            gate.notify_one();
            n
        };
        let (a, b) = tokio::join!(first, second);
        assert_eq!((a, b, calls.load(Ordering::SeqCst)), (2, 0, 2));
        assert!(!flight.is_running());
    }
}
