//! Static demo catalog used exclusively for the Phase 3 public landing page preview.
//!
//! Will be replaced by live PostgreSQL-backed API endpoints in Phase 6 (Marketplace).
//! Prices are stored as integer minor units (`price_grosze`) so display formatting
//! already mirrors the production money model.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CategoryIcon {
    Sport,
    Languages,
    Music,
    Dance,
    Art,
    Coding,
    Cooking,
    Kids,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CategoryItem {
    pub slug: &'static str,
    pub label: &'static str,
    pub subtitle: &'static str,
    pub listing_count: &'static str,
    pub icon: CategoryIcon,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AvailabilityTone {
    Available,
    FewLeft,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ActivityCardData {
    pub id: &'static str,
    pub title: &'static str,
    pub organizer: &'static str,
    pub category_slug: &'static str,
    pub category_label: &'static str,
    pub city: &'static str,
    pub district_or_mode: &'static str,
    pub age_range: &'static str,
    pub schedule: &'static str,
    pub price_grosze: i64,
    pub price_unit: &'static str,
    pub rating: &'static str,
    pub review_count: u16,
    pub availability: AvailabilityTone,
    pub image_src: &'static str,
    pub image_alt: &'static str,
}

impl ActivityCardData {
    /// Formats an integer minor-unit PLN amount into Polish display notation (e.g. `120 zł`).
    pub fn formatted_price(&self) -> String {
        let zloty = self.price_grosze / 100;
        let grosze = (self.price_grosze % 100).abs();
        if grosze == 0 {
            format!("{zloty} zł")
        } else {
            format!("{zloty},{grosze:02} zł")
        }
    }
}

pub const DEMO_CITIES: [&str; 6] = [
    "Wszystkie",
    "Warszawa",
    "Kraków",
    "Wrocław",
    "Gdańsk",
    "Online",
];

pub const DEMO_CATEGORIES: [CategoryItem; 8] = [
    CategoryItem {
        slug: "sport",
        label: "Sport i ruch",
        subtitle: "Tenis, pływanie, wspinaczka, joga",
        listing_count: "420+",
        icon: CategoryIcon::Sport,
    },
    CategoryItem {
        slug: "languages",
        label: "Języki obce",
        subtitle: "Konwersacje, egzaminy, zajęcia 1:1",
        listing_count: "310+",
        icon: CategoryIcon::Languages,
    },
    CategoryItem {
        slug: "music",
        label: "Muzyka",
        subtitle: "Pianino, gitara, wokal, produkcja",
        listing_count: "185+",
        icon: CategoryIcon::Music,
    },
    CategoryItem {
        slug: "dance",
        label: "Taniec",
        subtitle: "Współczesny, salsa, hip-hop, balet",
        listing_count: "160+",
        icon: CategoryIcon::Dance,
    },
    CategoryItem {
        slug: "art",
        label: "Sztuka i rękodzieło",
        subtitle: "Ceramika, rysunek, malarstwo, foto",
        listing_count: "215+",
        icon: CategoryIcon::Art,
    },
    CategoryItem {
        slug: "coding",
        label: "Technologia i nauka",
        subtitle: "Programowanie, robotyka, korepetycje",
        listing_count: "290+",
        icon: CategoryIcon::Coding,
    },
    CategoryItem {
        slug: "cooking",
        label: "Warsztaty kulinarne",
        subtitle: "Kuchnia świata, piekarstwo, kawa",
        listing_count: "95+",
        icon: CategoryIcon::Cooking,
    },
    CategoryItem {
        slug: "kids",
        label: "Dla dzieci i młodzieży",
        subtitle: "Kreatywne grupy, ruch, rozwój",
        listing_count: "380+",
        icon: CategoryIcon::Kids,
    },
];

pub const FEATURED_ACTIVITIES: [ActivityCardData; 3] = [
    ActivityCardData {
        id: "tenis-mokotow",
        title: "Tenis ziemny dla początkujących",
        organizer: "Akademia Ruchu Kort",
        category_slug: "sport",
        category_label: "Sport i ruch",
        city: "Warszawa",
        district_or_mode: "Mokotów",
        age_range: "Dorośli 18+",
        schedule: "Wt, Czw · 18:30",
        price_grosze: 9500,
        price_unit: "/ zajęcia",
        rating: "4,9",
        review_count: 142,
        availability: AvailabilityTone::Available,
        image_src: "/images/activity-tennis.jpg",
        image_alt: "Zajęcia tenisa ziemnego na słonecznym korcie",
    },
    ActivityCardData {
        id: "ceramika-kazimierz",
        title: "Warsztaty toczenia na kole garncarskim",
        organizer: "Pracownia Glina & Forma",
        category_slug: "art",
        category_label: "Sztuka i rękodzieło",
        city: "Kraków",
        district_or_mode: "Kazimierz",
        age_range: "16+",
        schedule: "Sob · 11:00",
        price_grosze: 18000,
        price_unit: "/ warsztat",
        rating: "5,0",
        review_count: 89,
        availability: AvailabilityTone::FewLeft,
        image_src: "/images/activity-ceramics.jpg",
        image_alt: "Ręce formujące ceramiczną misę na kole garncarskim",
    },
    ActivityCardData {
        id: "pianino-indywidualne",
        title: "Lekcje gry na pianinie (indywidualne)",
        organizer: "Studio Brzmienie",
        category_slug: "music",
        category_label: "Muzyka",
        city: "Wrocław",
        district_or_mode: "Krzyki",
        age_range: "6–15 lat",
        schedule: "Elastyczny grafik",
        price_grosze: 12000,
        price_unit: "/ 50 min",
        rating: "4,9",
        review_count: 64,
        availability: AvailabilityTone::Available,
        image_src: "/images/activity-piano.jpg",
        image_alt: "Nauczyciel muzyki prowadzący lekcję gry na pianinie",
    },
];

pub const RECOMMENDED_ACTIVITIES: [ActivityCardData; 3] = [
    ActivityCardData {
        id: "angielski-konwersacje",
        title: "Konwersacje z języka angielskiego (B2–C1)",
        organizer: "Szkoła Most Językowy",
        category_slug: "languages",
        category_label: "Języki obce",
        city: "Online",
        district_or_mode: "Na żywo · max 6 osób",
        age_range: "Dorośli",
        schedule: "Pon, Śr · 19:00",
        price_grosze: 7500,
        price_unit: "/ spotkanie",
        rating: "4,8",
        review_count: 214,
        availability: AvailabilityTone::Available,
        image_src: "/images/activity-english.jpg",
        image_alt: "Mała grupa dorosłych podczas konwersacji po angielsku",
    },
    ActivityCardData {
        id: "taniec-wspolczesny",
        title: "Taniec współczesny — grupa otwarta",
        organizer: "Przestrzeń Ruchu",
        category_slug: "dance",
        category_label: "Taniec",
        city: "Gdańsk",
        district_or_mode: "Wrzeszcz",
        age_range: "16+",
        schedule: "Śr · 18:00",
        price_grosze: 6500,
        price_unit: "/ zajęcia",
        rating: "4,9",
        review_count: 97,
        availability: AvailabilityTone::FewLeft,
        image_src: "/images/activity-dance.jpg",
        image_alt: "Kameralna grupa podczas zajęć tańca współczesnego",
    },
    ActivityCardData {
        id: "robotyka-python",
        title: "Robotyka i podstawy Pythona",
        organizer: "Lab Młodych Twórców",
        category_slug: "coding",
        category_label: "Technologia i nauka",
        city: "Warszawa",
        district_or_mode: "Śródmieście",
        age_range: "10–14 lat",
        schedule: "Pt · 16:30",
        price_grosze: 11000,
        price_unit: "/ zajęcia",
        rating: "5,0",
        review_count: 76,
        availability: AvailabilityTone::Available,
        image_src: "/images/activity-coding.jpg",
        image_alt: "Nastolatek uczący się robotyki i programowania przy laptopie",
    },
];

pub fn all_demo_activities() -> Vec<ActivityCardData> {
    let mut items = Vec::with_capacity(FEATURED_ACTIVITIES.len() + RECOMMENDED_ACTIVITIES.len());
    items.extend_from_slice(&FEATURED_ACTIVITIES);
    items.extend_from_slice(&RECOMMENDED_ACTIVITIES);
    items
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_pln_prices_cleanly() {
        assert_eq!(FEATURED_ACTIVITIES[0].formatted_price(), "95 zł");

        let with_grosze = ActivityCardData {
            price_grosze: 12950,
            ..FEATURED_ACTIVITIES[0]
        };
        assert_eq!(with_grosze.formatted_price(), "129,50 zł");
    }
}
