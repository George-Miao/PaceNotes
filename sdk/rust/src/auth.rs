use http::{HeaderMap, HeaderValue, header::AUTHORIZATION};

use crate::Error;

// Each backend chooses its own callback bounds: Tokio is Send + Sync; Compio is local.
pub(crate) struct Auth<P> {
    trip: Option<HeaderValue>,
    credential: Option<Credential<P>>,
}

enum Credential<P> {
    Fixed(HeaderValue),
    Current(P),
}

impl<P> Auth<P> {
    pub(crate) fn new(trip: Option<String>) -> Result<Self, Error> {
        let trip = trip
            .map(|id| {
                if !valid(id.as_bytes()) {
                    return Err(Error::Configuration("invalid trip ID"));
                }
                sensitive(id.into_bytes())
            })
            .transpose()?;
        Ok(Self {
            trip,
            credential: None,
        })
    }

    pub(crate) fn require_trip(&self) -> Result<(), Error> {
        self.trip
            .as_ref()
            .map(|_| ())
            .ok_or(Error::Configuration("trip ID is required for events"))
    }

    pub(crate) fn set_token(&mut self, token: &str) -> Result<(), Error> {
        self.credential = Some(Credential::Fixed(bearer(token.as_bytes())?));
        Ok(())
    }

    pub(crate) fn set_provider(&mut self, provider: P) {
        self.credential = Some(Credential::Current(provider));
    }

    pub(crate) async fn apply<Fut>(&self, headers: &mut HeaderMap) -> Result<(), Error>
    where
        P: Fn() -> Fut,
        Fut: Future<Output = Result<String, Error>>,
    {
        let Some(credential) = &self.credential else {
            if let Some(trip) = &self.trip {
                headers.insert(AUTHORIZATION, bearer(trip.as_bytes())?);
            }
            return Ok(());
        };
        let value = match credential {
            Credential::Fixed(value) => value.clone(),
            Credential::Current(provider) => bearer(provider().await?.as_bytes())?,
        };
        headers.insert(AUTHORIZATION, value);
        if let Some(trip) = &self.trip {
            headers.insert("x-pacenotes-trip-id", trip.clone());
        }
        Ok(())
    }
}

fn valid(token: &[u8]) -> bool {
    !token.is_empty() && token.iter().all(u8::is_ascii_graphic)
}

fn bearer(token: &[u8]) -> Result<HeaderValue, Error> {
    if !valid(token) {
        return Err(Error::Configuration("invalid bearer credential"));
    }
    let mut value = Vec::with_capacity(7 + token.len());
    value.extend_from_slice(b"Bearer ");
    value.extend_from_slice(token);
    sensitive(value)
}

fn sensitive(bytes: Vec<u8>) -> Result<HeaderValue, Error> {
    let mut value = HeaderValue::try_from(bytes)
        .map_err(|_| Error::Configuration("invalid authentication header"))?;
    value.set_sensitive(true);
    Ok(value)
}
