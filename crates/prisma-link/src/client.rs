use std::fs::{File, OpenOptions};
use std::io::{self, ErrorKind};
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::AsRawHandle;

use windows::Win32::Foundation::HANDLE;
use windows::Win32::System::Pipes::PeekNamedPipe;

use crate::{Capabilities, PROTOCOL, Reply, Request, read_frame, write_frame};

/// SECURITY_ANONYMOUS: o servidor não pode se passar pelo cliente.
const SECURITY_ANONYMOUS: u32 = 0;

pub struct Client {
    pipe: File,
    caps: Capabilities,
}

impl Client {
    /// Abre o pipe, manda `Hello` e espera `Capabilities`. Aceita qualquer
    /// protocolo do servidor; o que vale são as capacidades anunciadas.
    pub fn connect(name: &str, app_version: &str) -> io::Result<Client> {
        let mut pipe = OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(SECURITY_ANONYMOUS)
            .open(name)?;
        write_frame(
            &mut pipe,
            &Request::Hello {
                protocol: PROTOCOL,
                app_version: app_version.to_owned(),
            },
        )?;
        match read_frame::<_, Reply>(&mut pipe)? {
            Some(Reply::Capabilities {
                protocol,
                app_version,
                caps,
            }) if protocol >= 1 => Ok(Client {
                pipe,
                caps: Capabilities {
                    protocol,
                    app_version,
                    caps,
                },
            }),
            Some(_) => Err(io::Error::new(
                ErrorKind::InvalidData,
                "esperava Capabilities",
            )),
            None => Err(ErrorKind::UnexpectedEof.into()),
        }
    }

    pub fn capabilities(&self) -> &Capabilities {
        &self.caps
    }

    pub fn send(&mut self, req: &Request) -> io::Result<()> {
        write_frame(&mut self.pipe, req)
    }

    /// Próxima resposta conhecida; `Reply::Unknown` é pulada.
    pub fn recv(&mut self) -> io::Result<Reply> {
        loop {
            match read_frame::<_, Reply>(&mut self.pipe)? {
                Some(Reply::Unknown) => continue,
                Some(r) => return Ok(r),
                None => return Err(ErrorKind::UnexpectedEof.into()),
            }
        }
    }

    /// `false` quando o servidor fechou o pipe.
    pub fn alive(&self) -> bool {
        let h = HANDLE(self.pipe.as_raw_handle());
        unsafe { PeekNamedPipe(h, None, 0, None, None, None) }.is_ok()
    }
}
