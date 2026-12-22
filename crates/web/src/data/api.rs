//! Thin JSON HTTP helpers for client-side data loading (WASM hydration).
//!
//! SSR renders a loading state; data is fetched after hydration. On non-WASM
//! targets these helpers return an error so callers never perform I/O during SSR.

use serde::Serialize;
use serde::de::DeserializeOwned;

#[cfg(target_arch = "wasm32")]
async fn parse_response<T: DeserializeOwned>(response: gloo_net::http::Response) -> Result<T, String> {
    if response.ok() {
        response
            .json::<T>()
            .await
            .map_err(|_| "Otrzymano nieprawidłową odpowiedź serwera.".to_string())
    } else {
        let fallback = "Nie udało się wykonać operacji. Spróbuj ponownie.".to_string();
        match response.json::<kurs_shared::ApiErrorBody>().await {
            Ok(err) => Err(err.message),
            Err(_) => Err(fallback),
        }
    }
}

/// `GET` a JSON resource.
pub async fn get_json<T: DeserializeOwned>(url: &str) -> Result<T, String> {
    #[cfg(target_arch = "wasm32")]
    {
        let response = gloo_net::http::Request::get(url)
            .send()
            .await
            .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;
        parse_response(response).await
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = url;
        Err("Dane są dostępne po załadowaniu strony w przeglądarce.".to_string())
    }
}

/// `POST` a JSON body and decode the JSON response.
pub async fn post_json<B: Serialize, T: DeserializeOwned>(
    url: &str,
    payload: &B,
) -> Result<T, String> {
    #[cfg(target_arch = "wasm32")]
    {
        let body = serde_json::to_string(payload)
            .map_err(|_| "Nie udało się przygotować danych żądania.".to_string())?;
        let response = gloo_net::http::Request::post(url)
            .header("Content-Type", "application/json")
            .body(body)
            .map_err(|_| "Nie udało się wysłać żądania.".to_string())?
            .send()
            .await
            .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;
        parse_response(response).await
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = (url, payload);
        Err("Operacja jest dostępna po załadowaniu strony w przeglądarce.".to_string())
    }
}

/// `PUT` a JSON body and decode the JSON response.
pub async fn put_json<B: Serialize, T: DeserializeOwned>(
    url: &str,
    payload: &B,
) -> Result<T, String> {
    #[cfg(target_arch = "wasm32")]
    {
        let body = serde_json::to_string(payload)
            .map_err(|_| "Nie udało się przygotować danych żądania.".to_string())?;
        let response = gloo_net::http::Request::put(url)
            .header("Content-Type", "application/json")
            .body(body)
            .map_err(|_| "Nie udało się wysłać żądania.".to_string())?
            .send()
            .await
            .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;
        parse_response(response).await
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = (url, payload);
        Err("Operacja jest dostępna po załadowaniu strony w przeglądarce.".to_string())
    }
}

/// `POST` raw bytes (e.g. an image) and decode the JSON response.
pub async fn post_bytes<T: DeserializeOwned>(
    url: &str,
    bytes: Vec<u8>,
    content_type: &str,
) -> Result<T, String> {
    #[cfg(target_arch = "wasm32")]
    {
        let body = js_sys::Uint8Array::from(bytes.as_slice());
        let response = gloo_net::http::Request::post(url)
            .header("Content-Type", content_type)
            .body(body)
            .map_err(|_| "Nie udało się wysłać żądania.".to_string())?
            .send()
            .await
            .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;
        parse_response(response).await
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = (url, bytes, content_type);
        Err("Operacja jest dostępna po załadowaniu strony w przeglądarce.".to_string())
    }
}

/// `DELETE` a resource and decode the JSON response.
pub async fn delete_json<T: DeserializeOwned>(url: &str) -> Result<T, String> {
    #[cfg(target_arch = "wasm32")]
    {
        let response = gloo_net::http::Request::delete(url)
            .send()
            .await
            .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;
        parse_response(response).await
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = url;
        Err("Operacja jest dostępna po załadowaniu strony w przeglądarce.".to_string())
    }
}

/// `DELETE` a resource, mapping non-2xx responses to a user-facing message.
pub async fn delete(url: &str) -> Result<(), String> {
    #[cfg(target_arch = "wasm32")]
    {
        let response = gloo_net::http::Request::delete(url)
            .send()
            .await
            .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;
        if response.ok() {
            Ok(())
        } else {
            let fallback = "Nie udało się wykonać operacji. Spróbuj ponownie.".to_string();
            match response.json::<kurs_shared::ApiErrorBody>().await {
                Ok(err) => Err(err.message),
                Err(_) => Err(fallback),
            }
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = url;
        Err("Operacja jest dostępna po załadowaniu strony w przeglądarce.".to_string())
    }
}

/// Builds an `application/x-www-form-urlencoded`-style query string with percent-encoding.
pub fn encode_query(params: &[(&str, String)]) -> String {
    let mut encoded = String::new();
    for (key, value) in params {
        if !encoded.is_empty() {
            encoded.push('&');
        }
        encoded.push_str(&percent_encode(key));
        encoded.push('=');
        encoded.push_str(&percent_encode(value));
    }
    encoded
}

fn percent_encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() * 3);
    for byte in raw.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_query_pairs_safely() {
        let query = encode_query(&[
            ("q", "język angielski".to_string()),
            ("city", "Kraków".to_string()),
            ("page", "2".to_string()),
        ]);
        assert_eq!(
            query,
            "q=j%C4%99zyk%20angielski&city=Krak%C3%B3w&page=2"
        );
    }
}
