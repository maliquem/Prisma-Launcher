//! Cliente HTTP comum dos provedores: User-Agent fixo, timeout, espaçamento mínimo
//! entre requisições e mapeamento de erros para `ProviderError`.

use std::time::Duration;

use reqwest::StatusCode;
use reqwest::header::RETRY_AFTER;
use serde::de::DeserializeOwned;
use tokio::sync::Mutex;
use tokio::time::Instant;

use super::ProviderError;

const TIMEOUT: Duration = Duration::from_secs(20);
/// Maior arte aceita (as animadas do SteamGridDB passam de 10 MB); acima disso, recusa.
const MAX_BYTES: usize = 64 << 20;

pub struct Http {
    client: reqwest::Client,
    min_interval: Duration,
    last: Mutex<Instant>,
}

impl Http {
    pub fn new(min_interval: Duration) -> Http {
        let client = reqwest::Client::builder()
            .user_agent(concat!("PrismaLauncher/", env!("CARGO_PKG_VERSION")))
            .timeout(TIMEOUT)
            .build()
            .expect("cliente HTTP com configuração fixa");
        // A primeira requisição não espera.
        let now = Instant::now();
        let last = now.checked_sub(min_interval).unwrap_or(now);
        Http {
            client,
            min_interval,
            last: Mutex::new(last),
        }
    }

    /// Espera o que faltar para completar `min_interval` desde a requisição anterior.
    /// A trava fica presa durante a espera, então chamadas concorrentes entram em fila.
    async fn pace(&self) {
        let mut last = self.last.lock().await;
        let ready = *last + self.min_interval;
        if ready > Instant::now() {
            tokio::time::sleep_until(ready).await;
        }
        *last = Instant::now();
    }

    async fn send(
        &self,
        mut req: reqwest::RequestBuilder,
        headers: &[(&str, &str)],
    ) -> Result<reqwest::Response, ProviderError> {
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        self.pace().await;
        let resp = req
            .send()
            .await
            .map_err(|e| ProviderError::Network(e.without_url().to_string()))?;
        let status = resp.status();
        if status == StatusCode::TOO_MANY_REQUESTS {
            let retry_after = resp
                .headers()
                .get(RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.trim().parse::<u64>().ok());
            return Err(ProviderError::RateLimited { retry_after });
        }
        if status.as_u16() >= 400 {
            return Err(ProviderError::Http(status.as_u16()));
        }
        Ok(resp)
    }

    async fn decode<T: DeserializeOwned>(resp: reqwest::Response) -> Result<T, ProviderError> {
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| ProviderError::Network(e.without_url().to_string()))?;
        serde_json::from_slice(&bytes).map_err(|e| ProviderError::Parse(e.to_string()))
    }

    pub async fn get_json<T: DeserializeOwned>(
        &self,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<T, ProviderError> {
        let resp = self.send(self.client.get(url), headers).await?;
        Self::decode(resp).await
    }

    /// POST com corpo de texto (as consultas do IGDB), resposta em JSON.
    pub async fn post_text<T: DeserializeOwned>(
        &self,
        url: &str,
        headers: &[(&str, &str)],
        body: String,
    ) -> Result<T, ProviderError> {
        let resp = self.send(self.client.post(url).body(body), headers).await?;
        Self::decode(resp).await
    }

    /// POST de formulário (`application/x-www-form-urlencoded`), resposta em JSON.
    pub async fn post_form<T: DeserializeOwned>(
        &self,
        url: &str,
        headers: &[(&str, &str)],
        fields: &[(&str, &str)],
    ) -> Result<T, ProviderError> {
        let req = self
            .client
            .post(url)
            .header("content-type", "application/x-www-form-urlencoded")
            .body(form_encode(fields));
        Self::decode(self.send(req, headers).await?).await
    }

    /// POST com corpo JSON, resposta em JSON.
    pub async fn post_json<T: DeserializeOwned>(
        &self,
        url: &str,
        headers: &[(&str, &str)],
        body: &serde_json::Value,
    ) -> Result<T, ProviderError> {
        let req = self.client.post(url).json(body);
        Self::decode(self.send(req, headers).await?).await
    }

    /// Página de um site sem API: método, cabeçalhos e corpo livres. Devolve o endereço final (depois dos
    /// redirecionamentos; o login vencido costuma levar à página de entrar) e o texto.
    pub async fn page(
        &self,
        method: reqwest::Method,
        url: &str,
        headers: &[(&str, &str)],
        body: Option<String>,
    ) -> Result<(String, String), ProviderError> {
        let mut req = self.client.request(method, url);
        if let Some(b) = body {
            req = req.body(b);
        }
        let resp = self.send(req, headers).await?;
        let at = resp.url().to_string();
        let text = resp.text().await.map_err(|e| ProviderError::Network(e.without_url().to_string()))?;
        Ok((at, text))
    }

    pub async fn get_bytes(&self, url: &str) -> Result<Vec<u8>, ProviderError> {
        let mut resp = self.send(self.client.get(url), &[]).await?;
        let mut data = Vec::new();
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|e| ProviderError::Network(e.without_url().to_string()))?
        {
            if data.len() + chunk.len() > MAX_BYTES {
                return Err(ProviderError::Parse(format!("file larger than {} MB", MAX_BYTES >> 20)));
            }
            data.extend_from_slice(&chunk);
        }
        Ok(data)
    }
}

/// `k=v&k=v` com os valores em percent-encoding (só `A-Za-z0-9-._~` passam).
pub fn form_encode(fields: &[(&str, &str)]) -> String {
    fn enc(s: &str, out: &mut String) {
        for b in s.bytes() {
            match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => out.push(b as char),
                _ => out.push_str(&format!("%{b:02X}")),
            }
        }
    }
    let mut out = String::new();
    for (i, (k, v)) in fields.iter().enumerate() {
        if i > 0 {
            out.push('&');
        }
        enc(k, &mut out);
        out.push('=');
        enc(v, &mut out);
    }
    out
}

#[cfg(test)]
mod form_tests {
    use super::form_encode;

    #[test]
    fn encodes_reserved_characters() {
        assert_eq!(
            form_encode(&[("a", "x y"), ("redirect_uri", "https://e.com/p?o=c&x")]),
            "a=x%20y&redirect_uri=https%3A%2F%2Fe.com%2Fp%3Fo%3Dc%26x"
        );
        assert_eq!(form_encode(&[]), "");
    }
}
