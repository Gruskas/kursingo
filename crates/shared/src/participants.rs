//! Participant (learner/child) profile contracts shared by API and UI.

use serde::{Deserialize, Serialize};

pub const MAX_PARTICIPANT_NAME_LEN: usize = 80;
pub const MAX_PARTICIPANT_NOTES_LEN: usize = 500;
pub const MIN_BIRTH_YEAR: i16 = 1900;

/// Participant profile owned by an account (self or a child/ward).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParticipantDto {
    pub id: String,
    pub first_name: String,
    pub last_name: Option<String>,
    pub birth_year: Option<i16>,
    pub is_self: bool,
    pub notes: Option<String>,
}

/// `GET /api/v1/participants` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParticipantListResponse {
    pub items: Vec<ParticipantDto>,
}

/// Request body for creating or updating a participant profile.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParticipantInput {
    pub first_name: String,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub birth_year: Option<i16>,
    #[serde(default)]
    pub notes: Option<String>,
}

/// Validated participant fields ready for persistence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NormalizedParticipantInput {
    pub first_name: String,
    pub last_name: Option<String>,
    pub birth_year: Option<i16>,
    pub notes: Option<String>,
}

impl ParticipantInput {
    /// Trims and validates participant fields.
    pub fn normalize(self, current_year: i16) -> Result<NormalizedParticipantInput, &'static str> {
        let first_name = self.first_name.trim().to_string();
        if first_name.is_empty() {
            return Err("Podaj imię uczestnika.");
        }
        if first_name.chars().count() > MAX_PARTICIPANT_NAME_LEN {
            return Err("Imię może mieć maksymalnie 80 znaków.");
        }

        let last_name = trim_non_empty(self.last_name);
        if let Some(ref value) = last_name
            && value.chars().count() > MAX_PARTICIPANT_NAME_LEN
        {
            return Err("Nazwisko może mieć maksymalnie 80 znaków.");
        }

        let notes = trim_non_empty(self.notes);
        if let Some(ref value) = notes
            && value.chars().count() > MAX_PARTICIPANT_NOTES_LEN
        {
            return Err("Notatka może mieć maksymalnie 500 znaków.");
        }

        if let Some(year) = self.birth_year
            && !(MIN_BIRTH_YEAR..=current_year).contains(&year)
        {
            return Err("Rok urodzenia musi być poprawnym rokiem z przeszłości.");
        }

        Ok(NormalizedParticipantInput {
            first_name,
            last_name,
            birth_year: self.birth_year,
            notes,
        })
    }
}

fn trim_non_empty(value: Option<String>) -> Option<String> {
    value
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_and_trims_participant_input() {
        let input = ParticipantInput {
            first_name: "  Zofia ".to_string(),
            last_name: Some("  Kowalska ".to_string()),
            birth_year: Some(2015),
            notes: Some("  ".to_string()),
        };
        let normalized = input.normalize(2026).expect("valid participant");
        assert_eq!(normalized.first_name, "Zofia");
        assert_eq!(normalized.last_name.as_deref(), Some("Kowalska"));
        assert_eq!(normalized.birth_year, Some(2015));
        assert_eq!(normalized.notes, None);
    }

    #[test]
    fn rejects_invalid_participant_fields() {
        let empty = ParticipantInput::default();
        assert!(empty.normalize(2026).is_err());

        let future_year = ParticipantInput {
            first_name: "Jan".to_string(),
            birth_year: Some(2030),
            ..Default::default()
        };
        assert!(future_year.normalize(2026).is_err());

        let too_long = ParticipantInput {
            first_name: "a".repeat(81),
            ..Default::default()
        };
        assert!(too_long.normalize(2026).is_err());
    }
}
