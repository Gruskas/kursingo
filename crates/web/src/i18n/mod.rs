//! Minimal internationalization seam for UI copy.
//!
//! Polish (`Locale::Pl`) is the primary launch language. Keeping copy here
//! avoids scattering hardcoded strings across components and simplifies adding
//! future locales.

use kurs_shared::Locale;

pub const fn site_title(locale: Locale) -> &'static str {
    match locale {
        Locale::Pl => "Kursingo — Odkrywaj zajęcia, kursy i warsztaty",
    }
}

pub const fn site_description(locale: Locale) -> &'static str {
    match locale {
        Locale::Pl => {
            "Platforma łącząca uczestników i rodziców z organizatorami zajęć, kursów, lekcji oraz warsztatów."
        }
    }
}

pub const fn not_found_title(locale: Locale) -> &'static str {
    match locale {
        Locale::Pl => "Nie znaleziono strony",
    }
}

pub const fn not_found_body(locale: Locale) -> &'static str {
    match locale {
        Locale::Pl => "Sprawdź adres URL lub wróć na stronę główną.",
    }
}

pub const fn back_to_home(locale: Locale) -> &'static str {
    match locale {
        Locale::Pl => "Wróć na stronę główną",
    }
}
