//! Polish display formatters for marketplace dates and labels.

const MONTHS_PL: [&str; 12] = [
    "stycznia",
    "lutego",
    "marca",
    "kwietnia",
    "maja",
    "czerwca",
    "lipca",
    "sierpnia",
    "września",
    "października",
    "listopada",
    "grudnia",
];

const MONTHS_PL_NOMINATIVE: [&str; 12] = [
    "styczeń",
    "luty",
    "marzec",
    "kwiecień",
    "maj",
    "czerwiec",
    "lipiec",
    "sierpień",
    "wrzesień",
    "październik",
    "listopad",
    "grudzień",
];

struct ParsedTimestamp<'a> {
    year: u32,
    month: u32,
    day: u32,
    time: &'a str,
}

fn parse_rfc3339(raw: &str) -> Option<ParsedTimestamp<'_>> {
    let (date, rest) = raw.split_once('T')?;
    let mut date_parts = date.split('-');
    let year = date_parts.next()?.parse().ok()?;
    let month = date_parts.next()?.parse().ok()?;
    let day = date_parts.next()?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let time = rest.get(0..5)?;
    Some(ParsedTimestamp {
        year,
        month,
        day,
        time,
    })
}

/// Converts an RFC 3339 instant to the browser's local time before formatting.
/// Falls back to the literal timestamp representation during SSR.
#[cfg(target_arch = "wasm32")]
pub fn format_datetime_local_pl(raw: &str) -> String {
    let millis = js_sys::Date::parse(raw);
    if millis.is_nan() {
        return format_datetime_pl(raw);
    }
    let date = js_sys::Date::new(&wasm_bindgen::JsValue::from_f64(millis));
    let month = MONTHS_PL[(date.get_month() as usize).min(11)];
    format!(
        "{} {} {} · {:02}:{:02}",
        date.get_date(),
        month,
        date.get_full_year(),
        date.get_hours(),
        date.get_minutes()
    )
}

#[cfg(not(target_arch = "wasm32"))]
pub fn format_datetime_local_pl(raw: &str) -> String {
    format_datetime_pl(raw)
}

/// Local-time prompt for a session end, e.g. `19:30`.
#[cfg(target_arch = "wasm32")]
pub fn format_time_local_pl(raw: &str) -> String {
    let millis = js_sys::Date::parse(raw);
    if millis.is_nan() {
        return format_time_pl(raw);
    }
    let date = js_sys::Date::new(&wasm_bindgen::JsValue::from_f64(millis));
    format!("{:02}:{:02}", date.get_hours(), date.get_minutes())
}

#[cfg(not(target_arch = "wasm32"))]
pub fn format_time_local_pl(raw: &str) -> String {
    format_time_pl(raw)
}

/// Local-time date only, e.g. `2 marca 2026`.
#[cfg(target_arch = "wasm32")]
pub fn format_date_local_pl(raw: &str) -> String {
    let millis = js_sys::Date::parse(raw);
    if millis.is_nan() {
        return format_date_pl(raw);
    }
    let date = js_sys::Date::new(&wasm_bindgen::JsValue::from_f64(millis));
    let month = MONTHS_PL[(date.get_month() as usize).min(11)];
    format!("{} {} {}", date.get_date(), month, date.get_full_year())
}

#[cfg(not(target_arch = "wasm32"))]
pub fn format_date_local_pl(raw: &str) -> String {
    format_date_pl(raw)
}

/// Formats an RFC 3339 timestamp as `2 marca 2026 · 18:30`.
pub fn format_datetime_pl(raw: &str) -> String {
    let Some(parsed) = parse_rfc3339(raw) else {
        return raw.to_string();
    };
    let month = MONTHS_PL[(parsed.month - 1) as usize];
    format!(
        "{} {} {} · {}",
        parsed.day, month, parsed.year, parsed.time
    )
}

/// Formats an RFC 3339 timestamp as `2 marca 2026`.
pub fn format_date_pl(raw: &str) -> String {
    let Some(parsed) = parse_rfc3339(raw) else {
        return raw.to_string();
    };
    let month = MONTHS_PL[(parsed.month - 1) as usize];
    format!("{} {} {}", parsed.day, month, parsed.year)
}

/// Formats an RFC 3339 time component as `18:30`.
pub fn format_time_pl(raw: &str) -> String {
    parse_rfc3339(raw)
        .map(|parsed| parsed.time.to_string())
        .unwrap_or_else(|| raw.to_string())
}

/// Formats `YYYY-MM-DD` as `2 marca 2026`.
pub fn format_iso_date_pl(raw: &str) -> String {
    let mut parts = raw.split('-');
    let (Some(year), Some(month), Some(day)) = (parts.next(), parts.next(), parts.next()) else {
        return raw.to_string();
    };
    let (Ok(month), Ok(day)) = (month.parse::<u32>(), day.parse::<u32>()) else {
        return raw.to_string();
    };
    if !(1..=12).contains(&month) {
        return raw.to_string();
    }
    format!("{day} {} {year}", MONTHS_PL[(month - 1) as usize])
}

/// Formats `YYYY-MM` as `marzec 2026` (used for profile/booking groupings).
pub fn format_month_pl(year: u32, month: u32) -> String {
    if !(1..=12).contains(&month) {
        return format!("{year}");
    }
    format!("{} {year}", MONTHS_PL_NOMINATIVE[(month - 1) as usize])
}

/// Formats an age range with a neutral fallback for cards.
pub fn format_age_range_or(min_age: Option<i16>, max_age: Option<i16>) -> String {
    kurs_shared::marketplace::format_age_range_pl(min_age, max_age)
        .unwrap_or_else(|| "Wszystkie grupy wiekowe".to_string())
}

/// Joins a first name with an optional last name.
pub fn participant_display_name(first: &str, last: Option<&str>) -> String {
    match last.map(str::trim).filter(|s| !s.is_empty()) {
        Some(last) => format!("{first} {last}"),
        None => first.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_polish_dates_and_times() {
        assert_eq!(
            format_datetime_pl("2026-03-02T18:30:00Z"),
            "2 marca 2026 · 18:30"
        );
        assert_eq!(format_date_pl("2026-12-24T09:00:00+00:00"), "24 grudnia 2026");
        assert_eq!(format_time_pl("2026-12-24T09:05:00Z"), "09:05");
        assert_eq!(format_iso_date_pl("2026-11-05"), "5 listopada 2026");
        assert_eq!(format_month_pl(2026, 3), "marzec 2026");
    }

    #[test]
    fn falls_back_to_raw_values() {
        assert_eq!(format_datetime_pl("not-a-date"), "not-a-date");
        assert_eq!(format_iso_date_pl("bad"), "bad");
        assert_eq!(participant_display_name("Zofia", Some("Kowalska")), "Zofia Kowalska");
        assert_eq!(participant_display_name("Zofia", None), "Zofia");
    }
}
