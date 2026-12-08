//! Os quadros trocados entre launchers: JSON com prefixo u32 big-endian, um quadro por stream.

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use crate::SocialError;

/// O ALPN da parte social: outro programa iroh não fala com a gente por engano.
pub const ALPN: &[u8] = b"prisma-launcher/social/1";
/// Maior quadro aceito (o avatar em base64 é o maior).
pub const MAX_FRAME: u32 = 256 * 1024;

/// Disponível, ausente (eu marquei ou fiquei parado), ocupado (sem avisos) ou invisível (aparece offline).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    #[default]
    Online,
    Away,
    Busy,
    Invisible,
}

/// Modo de acesso a uma transmissão compartilhada pelo Prisma.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ShareAccess {
    #[default]
    Watch,
    Play,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InviteBody {
    pub link: String,
    pub game: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<ShareAccess>,
}

/// Oferta de arquivo ou pasta compartilhado via Prisma P2P em uma conversa.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileOfferBody {
    pub host_id: String,
    pub files_id: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub addrs: Vec<String>,
    pub share_id: u64,
    pub name: String,
    pub is_dir: bool,
    pub bytes: u64,
    pub file_count: u32,
    #[serde(default)]
    pub exclusive: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "t")]
pub enum Frame {
    Avatar { png_b64: String },
    FriendRequest { name: String, relay: Option<String> },
    FriendAccept { name: String },
    FriendRemove,
    /// Pareamento automático mútuo entre launchers na mesma VPN (ex.: ZeroTier).
    VpnAutoPair { name: String, relay: Option<String> },
    Presence {
        status: Status,
        game: Option<String>,
        since: Option<i64>,
        voice: Option<String>,
        /// Recado curto (até 60 letras).
        #[serde(default)]
        note: Option<String>,
        /// O nome de agora: quem recebe atualiza o que guardou no pedido de amizade.
        #[serde(default)]
        name: Option<String>,
        /// As redes que quem manda bloqueou: quem recebe também não usa essas com ele.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        nets_off: Vec<String>,
        /// ID público do Prisma (para compartilhamento direcionado de arquivos P2P).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        prisma_id: Option<String>,
    },
    Typing { conv: String },
    Msg {
        id: String,
        conv: String,
        at: i64,
        text: String,
        invite: Option<InviteBody>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        file: Option<FileOfferBody>,
    },
    Ack { id: String },
    /// Pedido de um amigo para assistir ou jogar junto (abre aviso no overlay do host).
    StreamRequest {
        id: String,
        mode: ShareAccess,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        game: Option<String>,
    },
    /// Resposta ao `StreamRequest`: aceito com link temporário ou recusado.
    StreamRequestReply {
        id: String,
        accepted: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mode: Option<ShareAccess>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        link: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        game: Option<String>,
    },
    GroupInvite { conv: String, name: String, owner: String, members: Vec<String> },
    GroupMembers { conv: String, members: Vec<String> },
    GroupLeave { conv: String },
    VoiceJoin { conv: String },
    VoiceLeave { conv: String },
    /// Resposta ao `VoiceJoin`: quem está na chamada.
    VoiceRoster { conv: String, members: Vec<String> },
    /// Resposta ao `VoiceJoin` quando a chamada já tem o limite.
    VoiceFull { conv: String },
    /// Mudo ou não; também é o sinal de vida da chamada, a cada 2 s.
    VoiceMute { conv: String, muted: bool },
}

pub async fn write_frame<W: AsyncWrite + Unpin>(w: &mut W, f: &Frame) -> Result<(), SocialError> {
    let body = serde_json::to_vec(f).map_err(|e| SocialError::Net(e.to_string()))?;
    if body.len() > MAX_FRAME as usize {
        return Err(SocialError::Net("quadro grande demais".into()));
    }
    let net = |e: std::io::Error| SocialError::Net(e.to_string());
    w.write_all(&(body.len() as u32).to_be_bytes()).await.map_err(net)?;
    w.write_all(&body).await.map_err(net)?;
    w.flush().await.map_err(net)
}

/// `None` quando o outro lado fechou o stream antes de um quadro.
pub async fn read_frame<R: AsyncRead + Unpin>(r: &mut R) -> Result<Option<Frame>, SocialError> {
    let mut len = [0u8; 4];
    match r.read_exact(&mut len).await {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(SocialError::Net(e.to_string())),
    }
    let len = u32::from_be_bytes(len);
    // Confere antes de alocar: um prefixo mentiroso não reserva memória.
    if len > MAX_FRAME {
        return Err(SocialError::Net(format!("quadro de {len} bytes passa do limite")));
    }
    let mut body = vec![0u8; len as usize];
    r.read_exact(&mut body).await.map_err(|e| SocialError::Net(e.to_string()))?;
    serde_json::from_slice(&body).map(Some).map_err(|e| SocialError::Net(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all() -> Vec<Frame> {
        vec![
            Frame::Avatar { png_b64: "iVBOR".into() },
            Frame::FriendRequest { name: "Ana".into(), relay: None },
            Frame::FriendAccept { name: "Bia".into() },
            Frame::FriendRemove,
            Frame::VpnAutoPair { name: "Leo".into(), relay: None },
            Frame::Presence {
                status: Status::Away,
                game: Some("Hades".into()),
                since: Some(1),
                voice: None,
                note: Some("já volto".into()),
                name: Some("Ana".into()),
                nets_off: vec!["rele".into()],
                prisma_id: Some("aabb".into()),
            },
            Frame::Typing { conv: "c".into() },
            Frame::Msg {
                id: "m".into(),
                conv: "c".into(),
                at: 5,
                text: "oi".into(),
                invite: Some(InviteBody { link: "prisma://x".into(), game: None, mode: Some(ShareAccess::Play) }),
                file: Some(FileOfferBody {
                    host_id: "aa".into(),
                    files_id: "bb".into(),
                    addrs: vec!["10.0.0.2:4433".into()],
                    share_id: 7,
                    name: "save.zip".into(),
                    is_dir: false,
                    bytes: 1024,
                    file_count: 1,
                    exclusive: true,
                }),
            },
            Frame::Ack { id: "m".into() },
            Frame::StreamRequest { id: "r1".into(), mode: ShareAccess::Watch, game: Some("Hades".into()) },
            Frame::StreamRequestReply {
                id: "r1".into(),
                accepted: true,
                mode: Some(ShareAccess::Watch),
                link: Some("prisma://x".into()),
                game: Some("Hades".into()),
            },
            Frame::GroupInvite { conv: "g".into(), name: "Turma".into(), owner: "A".into(), members: vec!["A".into()] },
            Frame::GroupMembers { conv: "g".into(), members: vec![] },
            Frame::GroupLeave { conv: "g".into() },
            Frame::VoiceJoin { conv: "g".into() },
            Frame::VoiceLeave { conv: "g".into() },
            Frame::VoiceRoster { conv: "g".into(), members: vec!["A".into()] },
            Frame::VoiceFull { conv: "g".into() },
            Frame::VoiceMute { conv: "g".into(), muted: true },
        ]
    }

    #[tokio::test]
    async fn frame_json_roundtrip() {
        let (mut a, mut b) = tokio::io::duplex(1 << 20);
        for f in all() {
            write_frame(&mut a, &f).await.unwrap();
            assert_eq!(read_frame(&mut b).await.unwrap(), Some(f));
        }
        drop(a);
        assert_eq!(read_frame(&mut b).await.unwrap(), None);
    }

    /// O launcher de antes não manda nem espera `nets_off`: os dois lados se entendem.
    #[test]
    fn presence_without_nets_is_compatible() {
        let old = r#"{"t":"Presence","status":"online","game":null,"since":null,"voice":null}"#;
        let Frame::Presence { nets_off, .. } = serde_json::from_str(old).unwrap() else { panic!() };
        assert!(nets_off.is_empty());
        let f = Frame::Presence { status: Status::Online, game: None, since: None, voice: None, note: None, name: None, nets_off: vec![], prisma_id: None };
        assert!(!serde_json::to_string(&f).unwrap().contains("nets_off"));
        assert!(!serde_json::to_string(&f).unwrap().contains("prisma_id"));
    }

    #[tokio::test]
    async fn oversized_frame_is_error() {
        let (mut a, mut b) = tokio::io::duplex(64);
        a.write_all(&(1u32 << 20).to_be_bytes()).await.unwrap();
        assert!(read_frame(&mut b).await.is_err());
        let big = Frame::Avatar { png_b64: "x".repeat(MAX_FRAME as usize) };
        assert!(write_frame(&mut a, &big).await.is_err());
    }
}
