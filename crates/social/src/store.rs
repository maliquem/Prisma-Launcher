//! Amigos, conversas e mensagens no banco do launcher (tabelas `social_*`, migração V11).

use std::net::SocketAddr;
use std::sync::Arc;

use launcher_core::library::{Db, DbError, Settings};
use rusqlite::{OptionalExtension, Row, params};
use crate::proto::{FileOfferBody, ShareAccess};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FriendState {
    RequestSent,
    RequestReceived,
    Friend,
    Blocked,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Friend {
    pub node_id: String,
    pub name: String,
    /// PNG; no JSON da tela vai em base64.
    #[serde(with = "b64")]
    pub avatar: Option<Vec<u8>>,
    pub relay: Option<String>,
    pub state: FriendState,
    pub last_seen: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConvKind {
    Direct,
    Group,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    pub id: String,
    pub kind: ConvKind,
    pub name: String,
    pub owner: Option<String>,
    pub members: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Delivery {
    Sent,
    Queued,
    Delivered,
}

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum MsgKind {
    Text,
    Invite {
        link: String,
        game: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mode: Option<ShareAccess>,
    },
    FileShare {
        file: FileOfferBody,
    },
}

/// A mensagem com a entrega de cada destinatário.
pub type MessageRow = (Message, Vec<(String, Delivery)>);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub conv: String,
    pub author: String,
    pub text: String,
    pub at: i64,
    pub kind: MsgKind,
}

fn enum_str<T: Serialize>(v: &T) -> String {
    serde_json::to_value(v).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default()
}

fn enum_from<T: for<'a> Deserialize<'a>>(s: String) -> rusqlite::Result<T> {
    serde_json::from_value(serde_json::Value::String(s))
        .map_err(|e| rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(e)))
}

/// O mesmo id dos dois lados: blake3 dos dois NodeIds em ordem.
pub fn direct_conv_id(a: &str, b: &str) -> String {
    let (x, y) = if a <= b { (a, b) } else { (b, a) };
    let mut h = blake3::Hasher::new_derive_key("prisma-launcher/social/direct/1");
    h.update(x.as_bytes());
    h.update(b"\0");
    h.update(y.as_bytes());
    h.finalize().to_hex()[..32].to_string()
}

#[derive(Clone)]
pub struct Store {
    db: Arc<Db>,
}

const MSG_COLS: &str = "m.id, m.conv, m.author, m.text, m.at, m.kind, m.link, m.game";
const FRIEND_COLS: &str = "node_id, name, avatar, relay, state, last_seen";

fn message_row(r: &Row) -> rusqlite::Result<Message> {
    let kind: String = r.get(5)?;
    Ok(Message {
        id: r.get(0)?,
        conv: r.get(1)?,
        author: r.get(2)?,
        text: r.get(3)?,
        at: r.get(4)?,
        kind: match kind.as_str() {
            "invite" => MsgKind::Invite { link: r.get::<_, Option<String>>(6)?.unwrap_or_default(), game: r.get(7)?, mode: None },
            "invite:watch" => MsgKind::Invite { link: r.get::<_, Option<String>>(6)?.unwrap_or_default(), game: r.get(7)?, mode: Some(ShareAccess::Watch) },
            "invite:play" => MsgKind::Invite { link: r.get::<_, Option<String>>(6)?.unwrap_or_default(), game: r.get(7)?, mode: Some(ShareAccess::Play) },
            "file" => r
                .get::<_, Option<String>>(6)?
                .and_then(|s| serde_json::from_str::<FileOfferBody>(&s).ok())
                .map(|file| MsgKind::FileShare { file })
                .unwrap_or(MsgKind::Text),
            _ => MsgKind::Text,
        },
    })
}

fn friend_row(r: &Row) -> rusqlite::Result<Friend> {
    Ok(Friend {
        node_id: r.get(0)?,
        name: r.get(1)?,
        avatar: r.get(2)?,
        relay: r.get(3)?,
        state: enum_from(r.get(4)?)?,
        last_seen: r.get(5)?,
    })
}

impl Store {
    pub fn new(db: Arc<Db>) -> Store {
        Store { db }
    }

    pub fn upsert_friend(&self, f: &Friend) -> Result<(), DbError> {
        self.db.with(|c| {
            c.execute(
                "INSERT INTO social_friends (node_id, name, avatar, relay, state, last_seen) VALUES (?1,?2,?3,?4,?5,?6)
                 ON CONFLICT(node_id) DO UPDATE SET name=?2, avatar=?3, relay=?4, state=?5, last_seen=?6",
                params![f.node_id, f.name, f.avatar, f.relay, enum_str(&f.state), f.last_seen],
            )
            .map(|_| ())
        })
    }

    pub fn friend(&self, node_id: &str) -> Result<Option<Friend>, DbError> {
        self.db.with(|c| {
            c.query_row(&format!("SELECT {FRIEND_COLS} FROM social_friends WHERE node_id = ?1"), [node_id], friend_row)
                .optional()
        })
    }

    pub fn friends(&self) -> Result<Vec<Friend>, DbError> {
        self.db.with(|c| {
            c.prepare(&format!("SELECT {FRIEND_COLS} FROM social_friends ORDER BY name"))?
                .query_map([], friend_row)?
                .collect()
        })
    }

    /// Endereços IP:porta salvos para este par (descoberta direta em LAN/VPN sem n0).
    pub fn peer_addrs(&self, node_id: &str) -> Result<Vec<SocketAddr>, DbError> {
        let Some(raw) = Settings::get(&self.db, &format!("social.peer_addrs.{node_id}"))? else {
            return Ok(Vec::new());
        };
        Ok(raw.split(',').filter_map(|s| s.trim().parse::<SocketAddr>().ok()).collect())
    }

    pub fn set_peer_addrs(&self, node_id: &str, addrs: &[SocketAddr]) -> Result<(), DbError> {
        let mut uniq: Vec<SocketAddr> = Vec::new();
        for &a in addrs {
            if !uniq.contains(&a) {
                uniq.push(a);
            }
        }
        let val: String = uniq.iter().map(SocketAddr::to_string).collect::<Vec<_>>().join(",");
        Settings::set(&self.db, &format!("social.peer_addrs.{node_id}"), &val)
    }

    /// Apaga o amigo e o que ainda seria (re)enviado a ele ('sent' sem recibo também).
    pub fn remove_friend(&self, node_id: &str) -> Result<(), DbError> {
        let key = format!("social.peer_addrs.{node_id}");
        self.db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute("DELETE FROM settings WHERE key = ?1", [&key])?;
            tx.execute("DELETE FROM social_delivery WHERE peer = ?1 AND state IN ('queued', 'sent')", [node_id])?;
            tx.execute("DELETE FROM social_friends WHERE node_id = ?1", [node_id])?;
            tx.commit()
        })
    }

    /// Pedidos recebidos há menos de `ttl` s (sem hora: de antes do prazo existir), sem carregar as fotos.
    pub fn pending_requests(&self, now: i64, ttl: i64) -> Result<usize, DbError> {
        self.db.with(|c| {
            c.query_row(
                "SELECT COUNT(*) FROM social_friends WHERE state = 'requestReceived' AND (last_seen IS NULL OR ?1 - last_seen < ?2)",
                params![now, ttl],
                |r| r.get::<_, i64>(0),
            )
            .map(|n| n as usize)
        })
    }

    /// Grava a conversa com os membros de agora; quem saiu da lista deixa de ter mensagem dela esperando.
    pub fn upsert_conversation(&self, conv: &Conversation) -> Result<(), DbError> {
        self.db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute(
                "INSERT INTO social_conversations (id, kind, name, owner) VALUES (?1,?2,?3,?4)
                 ON CONFLICT(id) DO UPDATE SET kind=?2, name=?3, owner=?4",
                params![conv.id, enum_str(&conv.kind), conv.name, conv.owner],
            )?;
            tx.execute("DELETE FROM social_members WHERE conv = ?1", [&conv.id])?;
            for m in &conv.members {
                tx.execute("INSERT OR IGNORE INTO social_members (conv, node_id) VALUES (?1, ?2)", [&conv.id, m])?;
            }
            tx.execute(
                "DELETE FROM social_delivery WHERE state IN ('queued', 'sent')
                   AND msg_id IN (SELECT id FROM social_messages WHERE conv = ?1)
                   AND peer NOT IN (SELECT node_id FROM social_members WHERE conv = ?1)",
                [&conv.id],
            )?;
            tx.commit()
        })
    }

    pub fn conversation(&self, id: &str) -> Result<Option<Conversation>, DbError> {
        Ok(self.select_conversations("WHERE id = ?1", [id])?.pop())
    }

    pub fn conversations(&self) -> Result<Vec<Conversation>, DbError> {
        self.select_conversations("", [])
    }

    fn select_conversations<P: rusqlite::Params>(&self, filter: &str, p: P) -> Result<Vec<Conversation>, DbError> {
        self.db.with(|c| {
            let mut convs: Vec<Conversation> = c
                .prepare(&format!("SELECT id, kind, name, owner FROM social_conversations {filter}"))?
                .query_map(p, |r| {
                    Ok(Conversation {
                        id: r.get(0)?,
                        kind: enum_from(r.get(1)?)?,
                        name: r.get(2)?,
                        owner: r.get(3)?,
                        members: Vec::new(),
                    })
                })?
                .collect::<rusqlite::Result<_>>()?;
            let mut st = c.prepare("SELECT node_id FROM social_members WHERE conv = ?1 ORDER BY node_id")?;
            for conv in &mut convs {
                conv.members = st.query_map([&conv.id], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
            }
            Ok(convs)
        })
    }

    /// Apaga a conversa, as mensagens e as entregas (que não voltam a ser reenviadas).
    pub fn delete_conversation(&self, id: &str) -> Result<(), DbError> {
        self.db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute("DELETE FROM social_delivery WHERE msg_id IN (SELECT id FROM social_messages WHERE conv = ?1)", [id])?;
            tx.execute("DELETE FROM social_messages WHERE conv = ?1", [id])?;
            tx.execute("DELETE FROM social_members WHERE conv = ?1", [id])?;
            tx.execute("DELETE FROM social_conversations WHERE id = ?1", [id])?;
            tx.commit()
        })
    }

    /// Apaga uma mensagem ainda local (p. ex. convite pendente descartado antes de ter link).
    pub fn delete_message(&self, id: &str) -> Result<(), DbError> {
        self.db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute("DELETE FROM social_delivery WHERE msg_id = ?1", [id])?;
            tx.execute("DELETE FROM social_messages WHERE id = ?1", [id])?;
            tx.commit()
        })
    }

    /// Guarda a mensagem e o estado por destinatário. `false` se o id já existia (chegou repetida).
    pub fn insert_message(&self, m: &Message, recipients: &[(String, Delivery)]) -> Result<bool, DbError> {
        let file_json: Option<String> = match &m.kind {
            MsgKind::FileShare { file } => serde_json::to_string(file).ok(),
            _ => None,
        };
        let (kind, link, game) = match &m.kind {
            MsgKind::Text => ("text", None, None),
            MsgKind::Invite { link, game, mode } => {
                let k = match mode {
                    Some(ShareAccess::Watch) => "invite:watch",
                    Some(ShareAccess::Play) => "invite:play",
                    None => "invite",
                };
                (k, Some(link.as_str()), game.as_deref())
            }
            MsgKind::FileShare { file } => ("file", file_json.as_deref(), Some(file.name.as_str())),
        };
        self.db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let n = tx.execute(
                "INSERT OR IGNORE INTO social_messages (id, conv, author, text, at, kind, link, game)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
                params![m.id, m.conv, m.author, m.text, m.at, kind, link, game],
            )?;
            if n == 0 {
                return Ok(false);
            }
            for (peer, d) in recipients {
                tx.execute(
                    "INSERT OR REPLACE INTO social_delivery (msg_id, peer, state) VALUES (?1,?2,?3)",
                    params![m.id, peer, enum_str(d)],
                )?;
            }
            tx.commit()?;
            Ok(true)
        })
    }

    /// As `limit` mais recentes antes de `before` (exclusivo; mais, se o segundo mais velho tiver outras), em ordem
    /// de envio, com a entrega de cada uma.
    pub fn messages(
        &self,
        conv: &str,
        before: Option<i64>,
        limit: usize,
    ) -> Result<Vec<MessageRow>, DbError> {
        self.db.with(|c| {
            let msgs: Vec<Message> = c
                .prepare(&format!(
                    // A página vai até o segundo da `limit`-ésima mais nova e leva esse segundo inteiro: a próxima
                    // (`at < before`) não pula as que dividem o mesmo segundo. Dentro dele, ordem de chegada.
                    "SELECT {MSG_COLS} FROM social_messages m WHERE m.conv = ?1 AND m.at < ?2 AND m.at >= COALESCE(
                       (SELECT at FROM social_messages WHERE conv = ?1 AND at < ?2 ORDER BY at DESC LIMIT 1 OFFSET ?3),
                       -9223372036854775808)
                     ORDER BY m.at, m.rowid"
                ))?
                .query_map(params![conv, before.unwrap_or(i64::MAX), limit.max(1) as i64 - 1], message_row)?
                .collect::<rusqlite::Result<_>>()?;
            let mut st = c.prepare("SELECT peer, state FROM social_delivery WHERE msg_id = ?1 ORDER BY peer")?;
            msgs.into_iter()
                .map(|m| {
                    let d = st
                        .query_map([&m.id], |r| Ok((r.get(0)?, enum_from(r.get(1)?)?)))?
                        .collect::<rusqlite::Result<_>>()?;
                    Ok((m, d))
                })
                .collect()
        })
    }

    pub fn message_author(&self, id: &str) -> Result<Option<String>, DbError> {
        self.db.with(|c| {
            c.query_row("SELECT author FROM social_messages WHERE id = ?1", [id], |r| r.get(0)).optional()
        })
    }

    pub fn queued_for(&self, peer: &str) -> Result<Vec<Message>, DbError> {
        self.db.with(|c| {
            c.prepare(&format!(
                "SELECT {MSG_COLS} FROM social_messages m JOIN social_delivery d ON d.msg_id = m.id
                 WHERE d.peer = ?1 AND d.state IN ('queued', 'sent') ORDER BY m.at, m.id"
            ))?
            .query_map([peer], message_row)?
            .collect()
        })
    }

    /// Dá o link ao cartão de convite local e põe os destinatários na fila.
    pub fn attach_invite(&self, msg_id: &str, link: &str, recipients: &[String]) -> Result<(), DbError> {
        self.db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute("UPDATE social_messages SET link = ?2 WHERE id = ?1", params![msg_id, link])?;
            for peer in recipients {
                tx.execute(
                    "INSERT OR IGNORE INTO social_delivery (msg_id, peer, state) VALUES (?1, ?2, 'queued')",
                    params![msg_id, peer],
                )?;
            }
            tx.commit()
        })
    }

    /// Queued → Sent; devolve se mudou (um Delivered não volta para trás).
    pub fn mark_sent(&self, msg_id: &str, peer: &str) -> Result<bool, DbError> {
        self.db.with(|c| {
            c.execute(
                "UPDATE social_delivery SET state = 'sent' WHERE msg_id = ?1 AND peer = ?2 AND state = 'queued'",
                params![msg_id, peer],
            )
            .map(|n| n > 0)
        })
    }

    /// Quem tem alguma mensagem esperando (Sent também: só o Ack prova que chegou).
    pub fn queued_peers(&self) -> Result<Vec<String>, DbError> {
        self.db.with(|c| {
            c.prepare("SELECT DISTINCT peer FROM social_delivery WHERE state IN ('queued', 'sent')")?
                .query_map([], |r| r.get(0))?
                .collect()
        })
    }

    pub fn set_delivery(&self, msg_id: &str, peer: &str, d: Delivery) -> Result<(), DbError> {
        self.db.with(|c| {
            c.execute(
                "UPDATE social_delivery SET state = ?3 WHERE msg_id = ?1 AND peer = ?2",
                params![msg_id, peer, enum_str(&d)],
            )
            .map(|_| ())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Store) {
        let d = tempfile::tempdir().unwrap();
        let db = Db::open(&d.path().join("l.db")).unwrap();
        (d, Store::new(Arc::new(db)))
    }

    fn msg(id: &str, at: i64) -> Message {
        Message { id: id.into(), conv: "c".into(), author: "A".into(), text: "oi".into(), at, kind: MsgKind::Text }
    }

    fn friend(id: &str) -> Friend {
        Friend {
            node_id: id.into(),
            name: id.into(),
            avatar: None,
            relay: None,
            state: FriendState::Friend,
            last_seen: None,
        }
    }

    #[test]
    fn social_tables_exist_after_migrating() {
        let (_d, s) = store();
        let (v, n): (i64, i64) = s
            .db
            .with(|c| {
                Ok((
                    c.pragma_query_value(None, "user_version", |r| r.get(0))?,
                    c.query_row(
                        "SELECT COUNT(*) FROM sqlite_master WHERE name LIKE 'social_%' AND type = 'table'",
                        [],
                        |r| r.get(0),
                    )?,
                ))
            })
            .unwrap();
        assert_eq!((v, n), (launcher_core::library::SCHEMA_VERSION, 5));
    }

    #[test]
    fn insert_message_is_idempotent() {
        let (_d, s) = store();
        let r = [("B".to_string(), Delivery::Sent)];
        assert!(s.insert_message(&msg("m1", 1), &r).unwrap());
        assert!(!s.insert_message(&msg("m1", 1), &r).unwrap());
        assert_eq!(s.messages("c", None, 50).unwrap().len(), 1);
    }

    #[test]
    fn queued_for_lists_only_pending() {
        let (_d, s) = store();
        s.insert_message(&msg("m1", 1), &[("B".into(), Delivery::Queued), ("C".into(), Delivery::Delivered)])
            .unwrap();
        assert_eq!(s.queued_for("B").unwrap().len(), 1);
        assert_eq!(s.queued_for("C").unwrap().len(), 0);
        s.set_delivery("m1", "B", Delivery::Delivered).unwrap();
        assert!(s.queued_for("B").unwrap().is_empty());
    }

    #[test]
    fn sent_stays_pending_until_ack() {
        let (_d, s) = store();
        s.insert_message(&msg("m1", 1), &[("B".into(), Delivery::Queued)]).unwrap();
        assert!(s.mark_sent("m1", "B").unwrap());
        assert_eq!(s.queued_for("B").unwrap().len(), 1);
        assert_eq!(s.queued_peers().unwrap(), vec!["B".to_string()]);
        s.set_delivery("m1", "B", Delivery::Delivered).unwrap();
        assert!(s.queued_for("B").unwrap().is_empty());
        assert!(s.queued_peers().unwrap().is_empty());
    }

    #[test]
    fn remove_friend_drops_queue() {
        let (_d, s) = store();
        s.upsert_friend(&friend("B")).unwrap();
        s.insert_message(&msg("m1", 1), &[("B".into(), Delivery::Queued)]).unwrap();
        s.remove_friend("B").unwrap();
        assert!(s.friend("B").unwrap().is_none());
        assert!(s.queued_for("B").unwrap().is_empty());
    }

    #[test]
    fn remove_friend_drops_sent_without_ack() {
        let (_d, s) = store();
        s.upsert_friend(&friend("B")).unwrap();
        s.insert_message(&msg("m1", 1), &[("B".into(), Delivery::Queued)]).unwrap();
        assert!(s.mark_sent("m1", "B").unwrap());
        s.remove_friend("B").unwrap();
        assert!(s.queued_for("B").unwrap().is_empty());
        assert!(s.queued_peers().unwrap().is_empty());
    }

    #[test]
    fn delete_conversation_drops_messages_and_queue() {
        let (_d, s) = store();
        s.insert_message(&msg("m1", 1), &[("B".into(), Delivery::Queued)]).unwrap();
        s.delete_conversation("c").unwrap();
        assert!(s.messages("c", None, 10).unwrap().is_empty());
        assert!(s.queued_peers().unwrap().is_empty());
    }

    #[test]
    fn messages_page_keeps_same_second_together() {
        let (_d, s) = store();
        for i in 0..5 {
            s.insert_message(&msg(&format!("z{i}"), 7), &[]).unwrap();
        }
        let page: Vec<String> = s.messages("c", None, 2).unwrap().into_iter().map(|(m, _)| m.id).collect();
        assert_eq!(page, ["z0", "z1", "z2", "z3", "z4"], "o segundo inteiro, na ordem de chegada");
        assert!(s.messages("c", Some(7), 2).unwrap().is_empty());
    }

    #[test]
    fn message_author_by_id() {
        let (_d, s) = store();
        s.insert_message(&msg("m1", 1), &[]).unwrap();
        assert_eq!(s.message_author("m1").unwrap().as_deref(), Some("A"));
        assert_eq!(s.message_author("m2").unwrap(), None);
    }

    #[test]
    fn conversation_by_id() {
        let (_d, s) = store();
        for id in ["g1", "g2"] {
            let c = Conversation { id: id.into(), kind: ConvKind::Group, name: id.into(), owner: None, members: vec!["A".into()] };
            s.upsert_conversation(&c).unwrap();
        }
        assert_eq!(s.conversation("g2").unwrap().unwrap().name, "g2");
        assert!(s.conversation("g3").unwrap().is_none());
    }

    #[test]
    fn member_who_left_has_nothing_waiting() {
        let (_d, s) = store();
        let mut g = Conversation { id: "c".into(), kind: ConvKind::Group, name: "g".into(), owner: None, members: vec!["A".into(), "B".into(), "C".into()] };
        s.upsert_conversation(&g).unwrap();
        s.insert_message(&msg("m1", 1), &[("B".into(), Delivery::Queued), ("C".into(), Delivery::Queued)]).unwrap();
        g.members.retain(|m| m != "B");
        s.upsert_conversation(&g).unwrap();
        assert!(s.queued_for("B").unwrap().is_empty(), "B saiu: a mensagem não espera mais por ele");
        assert_eq!(s.queued_for("C").unwrap().len(), 1);
    }

    #[test]
    fn pending_requests_counts_fresh_received_only() {
        let (_d, s) = store();
        let req = |id: &str, seen| Friend { state: FriendState::RequestReceived, last_seen: seen, ..friend(id) };
        for f in [req("A", Some(100)), req("B", Some(10)), req("C", None), friend("D")] {
            s.upsert_friend(&f).unwrap();
        }
        assert_eq!(s.pending_requests(110, 50).unwrap(), 2, "A (novo) e C (sem hora); B venceu, D é amigo");
    }

    #[test]
    fn direct_conv_id_is_symmetric() {
        assert_eq!(direct_conv_id("a", "b"), direct_conv_id("b", "a"));
        assert_ne!(direct_conv_id("a", "b"), direct_conv_id("a", "c"));
    }

    #[test]
    fn messages_pages_in_send_order() {
        let (_d, s) = store();
        for i in 1..=5 {
            s.insert_message(&msg(&format!("m{i}"), i), &[]).unwrap();
        }
        let page: Vec<i64> = s.messages("c", Some(5), 2).unwrap().into_iter().map(|(m, _)| m.at).collect();
        assert_eq!(page, vec![3, 4]);
    }

    #[test]
    fn conversation_roundtrip_with_members() {
        let (_d, s) = store();
        let c = Conversation {
            id: "g".into(),
            kind: ConvKind::Group,
            name: "Turma".into(),
            owner: Some("A".into()),
            members: vec!["A".into(), "B".into()],
        };
        s.upsert_conversation(&c).unwrap();
        assert_eq!(s.conversations().unwrap(), vec![c]);
    }

    #[test]
    fn peer_addrs_roundtrip_and_clear_on_remove() {
        let (_d, s) = store();
        s.upsert_friend(&friend("A")).unwrap();
        let a1: SocketAddr = "10.254.64.10:42000".parse().unwrap();
        let a2: SocketAddr = "192.168.1.50:42000".parse().unwrap();
        s.set_peer_addrs("A", &[a1, a2, a1]).unwrap();
        assert_eq!(s.peer_addrs("A").unwrap(), vec![a1, a2]);
        s.remove_friend("A").unwrap();
        assert!(s.peer_addrs("A").unwrap().is_empty());
    }
}

/// `Option<Vec<u8>>` como base64 no JSON (a tela monta a `data:` URL).
mod b64 {
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(v: &Option<Vec<u8>>, s: S) -> Result<S::Ok, S::Error> {
        match v {
            Some(b) => s.serialize_some(&data_encoding::BASE64.encode(b)),
            None => s.serialize_none(),
        }
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Vec<u8>>, D::Error> {
        Option::<String>::deserialize(d)?
            .map(|t| data_encoding::BASE64.decode(t.as_bytes()).map_err(serde::de::Error::custom))
            .transpose()
    }
}
