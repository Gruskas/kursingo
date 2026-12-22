//! Idempotent development-only marketplace catalog seeder.
//!
//! Safety guarantees:
//! - Refuses to run unless `AppEnv::Dev` is active.
//! - Demo organizer user accounts are created with `is_active = FALSE` and a
//!   non-verifiable sentinel hash so they can never be used to log in.
//! - Re-running on startup is idempotent and will not duplicate activities,
//!   groups, or upcoming sessions.

use anyhow::{Context, bail};
use chrono::{Duration, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::config::AppEnv;

const LOCKED_DEMO_PASSWORD_HASH: &str = "!locked-dev-seed-account!";

pub(crate) struct SeedOrganizer {
    pub(crate) email: &'static str,
    pub(crate) slug: &'static str,
    pub(crate) display_name: &'static str,
    pub(crate) city: &'static str,
    pub(crate) bio: &'static str,
    pub(crate) verified: bool,
}

pub(crate) struct SeedActivity {
    pub(crate) organizer_slug: &'static str,
    pub(crate) category_slug: &'static str,
    pub(crate) slug: &'static str,
    pub(crate) title: &'static str,
    pub(crate) summary: &'static str,
    pub(crate) description: &'static str,
    pub(crate) delivery_mode: &'static str,
    pub(crate) price_minor: i64,
    pub(crate) price_unit: &'static str,
    pub(crate) min_age: Option<i16>,
    pub(crate) max_age: Option<i16>,
    pub(crate) city: Option<&'static str>,
    pub(crate) district: Option<&'static str>,
    pub(crate) address_line: Option<&'static str>,
    pub(crate) cover_image_url: Option<&'static str>,
    pub(crate) is_featured: bool,
    pub(crate) group_name: &'static str,
    pub(crate) schedule_label: &'static str,
    pub(crate) capacity: i32,
    pub(crate) first_session_in_days: i64,
    pub(crate) session_hour_utc: i64,
    pub(crate) duration_minutes: i64,
}

pub(crate) const DEMO_ORGANIZERS: [SeedOrganizer; 8] = [
    SeedOrganizer {
        email: "demo-kort@kurs.local",
        slug: "akademia-ruchu-kort",
        display_name: "Akademia Ruchu Kort",
        city: "Warszawa",
        bio: "Kameralne zajęcia tenisa ziemnego dla dorosłych i młodzieży na krytych oraz otwartych kortach Mokotowa.",
        verified: true,
    },
    SeedOrganizer {
        email: "demo-glina@kurs.local",
        slug: "pracownia-glina-i-forma",
        display_name: "Pracownia Glina & Forma",
        city: "Kraków",
        bio: "Autorska pracownia ceramiczna na Kazimierzu prowadząca warsztaty toczenia na kole oraz szkliwienia.",
        verified: true,
    },
    SeedOrganizer {
        email: "demo-brzmienie@kurs.local",
        slug: "studio-brzmienie",
        display_name: "Studio Brzmienie",
        city: "Wrocław",
        bio: "Indywidualne lekcje pianina, gitary i wokalu z doświadczonymi muzykami sesyjnymi i pedagogami.",
        verified: true,
    },
    SeedOrganizer {
        email: "demo-most@kurs.local",
        slug: "szkola-most-jezykowy",
        display_name: "Szkoła Most Językowy",
        city: "Warszawa",
        bio: "Praktyczne konwersacje w małych grupach online z lektorami i native speakerami.",
        verified: true,
    },
    SeedOrganizer {
        email: "demo-taniec@kurs.local",
        slug: "przestrzen-ruchu",
        display_name: "Przestrzeń Ruchu",
        city: "Gdańsk",
        bio: "Nowoczesne studio tańca współczesnego i świadomej pracy z ciałem w sercu Wrzeszcza.",
        verified: true,
    },
    SeedOrganizer {
        email: "demo-lab@kurs.local",
        slug: "lab-mlodych-tworcow",
        display_name: "Lab Młodych Twórców",
        city: "Warszawa",
        bio: "Warsztaty programowania, elektroniki i robotyki dla dzieci i nastolatków w małych zespołach projektowych.",
        verified: true,
    },
    SeedOrganizer {
        email: "demo-kuchnia@kurs.local",
        slug: "studio-smaku-poznan",
        display_name: "Studio Smaku",
        city: "Poznań",
        bio: "Autorskie warsztaty kulinarne, wypiek pieczywa na zakwasie i kuchnia śródziemnomorska.",
        verified: true,
    },
    SeedOrganizer {
        email: "demo-dzieci@kurs.local",
        slug: "akademia-malych-odkrywcow",
        display_name: "Akademia Małych Odkrywców",
        city: "Kraków",
        bio: "Zajęcia ogólnorozwojowe, plastyczne i ruchowe dla dzieci w wieku przedszkolnym i wczesnoszkolnym.",
        verified: true,
    },
];

pub(crate) const DEMO_ACTIVITIES: [SeedActivity; 8] = [
    SeedActivity {
        organizer_slug: "akademia-ruchu-kort",
        category_slug: "sport",
        slug: "tenis-ziemny-dla-poczatkujacych-mokotow",
        title: "Tenis ziemny dla początkujących",
        summary: "Nauka techniki uderzeń, pracy nóg i zasad gry w kameralnej grupie do 4 osób.",
        description: "Zajęcia zaprojektowane z myślą o dorosłych rozpoczynających przygodę z tenisem. Zapewniamy rakiety testowe, piłki oraz stałą opiekę licencjonowanego trenera PZT. Każde spotkanie trwa 60 minut i łączy rozgrzewkę, ćwiczenia techniczne oraz gry zadaniowe.",
        delivery_mode: "in_person",
        price_minor: 9500,
        price_unit: "session",
        min_age: Some(18),
        max_age: None,
        city: Some("Warszawa"),
        district: Some("Mokotów"),
        address_line: Some("ul. Piaseczyńska 71"),
        cover_image_url: Some("/images/activity-tennis.jpg"),
        is_featured: true,
        group_name: "Grupa wieczorna — podstawy",
        schedule_label: "Wt, Czw · 18:30",
        capacity: 4,
        first_session_in_days: 2,
        session_hour_utc: 17,
        duration_minutes: 60,
    },
    SeedActivity {
        organizer_slug: "pracownia-glina-i-forma",
        category_slug: "art",
        slug: "warsztaty-toczenia-na-kole-garncarskim",
        title: "Warsztaty toczenia na kole garncarskim",
        summary: "Dwugodzinne spotkanie w pracowni na Kazimierzu — wszystkie materiały i wypał w cenie.",
        description: "Podczas kameralnych warsztatów poznasz podstawy centrowania gliny oraz formowania naczyń na elektrycznym kole garncarskim. Każdy uczestnik tworzy 2–3 autorskie naczynia, które po wysuszeniu i dwukrotnym wypale są gotowe do odbioru.",
        delivery_mode: "in_person",
        price_minor: 18000,
        price_unit: "workshop",
        min_age: Some(16),
        max_age: None,
        city: Some("Kraków"),
        district: Some("Kazimierz"),
        address_line: Some("ul. Józefa 24"),
        cover_image_url: Some("/images/activity-ceramics.jpg"),
        is_featured: true,
        group_name: "Sobotnie koło garncarskie",
        schedule_label: "Sob · 11:00",
        capacity: 6,
        first_session_in_days: 4,
        session_hour_utc: 10,
        duration_minutes: 120,
    },
    SeedActivity {
        organizer_slug: "studio-brzmienie",
        category_slug: "music",
        slug: "lekcje-gry-na-pianinie-indywidualne",
        title: "Lekcje gry na pianinie (indywidualne)",
        summary: "Indywidualny program nauki gry klasycznej i rozrywkowej dopasowany do wieku ucznia.",
        description: "Zajęcia 1:1 prowadzone na akustycznym pianinie w wyciszonym studiu we Wrocławiu. Program obejmuje czytanie nut, poczucie rytmu, improwizację oraz repertuar wybrany wspólnie z uczniem i rodzicem.",
        delivery_mode: "in_person",
        price_minor: 12000,
        price_unit: "session",
        min_age: Some(6),
        max_age: Some(15),
        city: Some("Wrocław"),
        district: Some("Krzyki"),
        address_line: Some("ul. Powstańców Śląskich 118"),
        cover_image_url: Some("/images/activity-piano.jpg"),
        is_featured: true,
        group_name: "Lekcje indywidualne 50 min",
        schedule_label: "Elastyczny grafik",
        capacity: 1,
        first_session_in_days: 3,
        session_hour_utc: 15,
        duration_minutes: 50,
    },
    SeedActivity {
        organizer_slug: "szkola-most-jezykowy",
        category_slug: "languages",
        slug: "konwersacje-jezyk-angielski-b2-c1",
        title: "Konwersacje z języka angielskiego (B2–C1)",
        summary: "Spotkania na żywo online w grupie do 6 osób skoncentrowane na płynności mówienia.",
        description: "Przełam barierę językową podczas tematycznych dyskusji biznesowych i codziennych. Przed każdymi zajęciami otrzymujesz krótkie materiały przygotowujące, a po spotkaniu spersonalizowane notatki ze słownictwem.",
        delivery_mode: "online",
        price_minor: 7500,
        price_unit: "session",
        min_age: Some(18),
        max_age: None,
        city: None,
        district: None,
        address_line: None,
        cover_image_url: Some("/images/activity-english.jpg"),
        is_featured: false,
        group_name: "Konwersacje wieczorne B2–C1",
        schedule_label: "Pon, Śr · 19:00",
        capacity: 6,
        first_session_in_days: 2,
        session_hour_utc: 18,
        duration_minutes: 60,
    },
    SeedActivity {
        organizer_slug: "przestrzen-ruchu",
        category_slug: "dance",
        slug: "taniec-wspolczesny-grupa-otwarta",
        title: "Taniec współczesny — grupa otwarta",
        summary: "Dynamiczne zajęcia łączące technikę floorwork, świadomość oddechu i autorską choreografię.",
        description: "Otwarte zajęcia dla osób z podstawowym doświadczeniem ruchowym lub tańcem. Pracujemy nad płynnością przejść, dynamiką i ekspresją sceniczną w jasnej sali z profesjonalną podłogą baletową.",
        delivery_mode: "in_person",
        price_minor: 6500,
        price_unit: "session",
        min_age: Some(16),
        max_age: None,
        city: Some("Gdańsk"),
        district: Some("Wrzeszcz"),
        address_line: Some("ul. Wajdeloty 12"),
        cover_image_url: Some("/images/activity-dance.jpg"),
        is_featured: false,
        group_name: "Środowa grupa otwarta",
        schedule_label: "Śr · 18:00",
        capacity: 12,
        first_session_in_days: 3,
        session_hour_utc: 17,
        duration_minutes: 75,
    },
    SeedActivity {
        organizer_slug: "lab-mlodych-tworcow",
        category_slug: "coding",
        slug: "robotyka-i-podstawy-pythona",
        title: "Robotyka i podstawy Pythona",
        summary: "Praktyczne zajęcia projektowe — budowa robotów z czujnikami i programowanie w Pythonie.",
        description: "Uczestnicy pracują w parach na zestawach edukacyjnych z mikrokontrolerami, poznając logikę programowania, pętle, funkcje oraz obsługę czujników odległości i światła. Sprzęt zapewnia organizator.",
        delivery_mode: "hybrid",
        price_minor: 11000,
        price_unit: "session",
        min_age: Some(10),
        max_age: Some(14),
        city: Some("Warszawa"),
        district: Some("Śródmieście"),
        address_line: Some("ul. Mokotowska 49"),
        cover_image_url: Some("/images/activity-coding.jpg"),
        is_featured: false,
        group_name: "Piątkowy klub konstruktorów",
        schedule_label: "Pt · 16:30",
        capacity: 10,
        first_session_in_days: 5,
        session_hour_utc: 15,
        duration_minutes: 90,
    },
    SeedActivity {
        organizer_slug: "studio-smaku-poznan",
        category_slug: "cooking",
        slug: "wypiek-chleba-na-zakwasie-warsztaty",
        title: "Wypiek rzemieślniczego chleba na zakwasie",
        summary: "Poznaj tajniki fermentacji, składania ciasta i wypieku w warunkach domowych.",
        description: "Praktyczne warsztaty piekarnicze dla pasjonatów dobrego jedzenia. Każdy uczestnik zabiera do domu własny słoiczek aktywnego zakwasu, świeżo upieczony bochenek oraz skrypt z przepisami.",
        delivery_mode: "in_person",
        price_minor: 21000,
        price_unit: "workshop",
        min_age: Some(16),
        max_age: None,
        city: Some("Poznań"),
        district: Some("Jeżyce"),
        address_line: Some("ul. Jackowskiego 32"),
        cover_image_url: None,
        is_featured: false,
        group_name: "Weekendowa pracownia piekarnicza",
        schedule_label: "Niedz · 10:00",
        capacity: 8,
        first_session_in_days: 6,
        session_hour_utc: 9,
        duration_minutes: 180,
    },
    SeedActivity {
        organizer_slug: "akademia-malych-odkrywcow",
        category_slug: "kids",
        slug: "kreatywna-pracownia-sensoplastyki",
        title: "Kreatywna pracownia plastyczno-ruchowa",
        summary: "Bezpieczne zajęcia rozwijające motorykę małą, wyobraźnię i współpracę w grupie rówieśniczej.",
        description: "Cykl cotygodniowych spotkań dla dzieci łączących eksperymenty plastyczne z zabawami ruchowymi i muzycznymi. Materiały są w pełni bezpieczne i nietoksyczne.",
        delivery_mode: "in_person",
        price_minor: 24000,
        price_unit: "month",
        min_age: Some(4),
        max_age: Some(7),
        city: Some("Kraków"),
        district: Some("Podgórze"),
        address_line: Some("ul. Kalwaryjska 18"),
        cover_image_url: None,
        is_featured: false,
        group_name: "Grupa popołudniowa 4–7 lat",
        schedule_label: "Czw · 16:30",
        capacity: 10,
        first_session_in_days: 4,
        session_hour_utc: 15,
        duration_minutes: 55,
    },
];

/// Seeds idempotent Polish sample marketplace data strictly in `AppEnv::Dev`.
pub async fn seed_dev_catalog(pool: &PgPool, env: AppEnv) -> anyhow::Result<()> {
    if env != AppEnv::Dev {
        bail!("refusing to seed demo marketplace data outside dev environment");
    }

    let mut tx = pool
        .begin()
        .await
        .context("failed to start dev seed transaction")?;

    for org in DEMO_ORGANIZERS {
        let user_id: Uuid = match sqlx::query_scalar::<_, Uuid>(
            "SELECT id FROM users WHERE LOWER(email) = LOWER($1)",
        )
        .bind(org.email)
        .fetch_optional(&mut *tx)
        .await?
        {
            Some(id) => id,
            None => {
                sqlx::query_scalar::<_, Uuid>(
                    "INSERT INTO users (email, password_hash, display_name, preferred_locale, is_active)
                     VALUES ($1, $2, $3, 'pl', FALSE)
                     RETURNING id",
                )
                .bind(org.email)
                .bind(LOCKED_DEMO_PASSWORD_HASH)
                .bind(org.display_name)
                .fetch_one(&mut *tx)
                .await?
            }
        };

        sqlx::query(
            "INSERT INTO user_roles (user_id, role)
             VALUES ($1, 'organizer')
             ON CONFLICT (user_id, role) DO NOTHING",
        )
        .bind(user_id)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "INSERT INTO organizer_profiles
                (user_id, slug, display_name, bio, city, country_code, default_currency, verified_at)
             VALUES ($1, $2, $3, $4, $5, 'PL', 'PLN', CASE WHEN $6 THEN NOW() ELSE NULL END)
             ON CONFLICT (slug) DO UPDATE SET
                display_name = EXCLUDED.display_name,
                bio = EXCLUDED.bio,
                city = EXCLUDED.city",
        )
        .bind(user_id)
        .bind(org.slug)
        .bind(org.display_name)
        .bind(org.bio)
        .bind(org.city)
        .bind(org.verified)
        .execute(&mut *tx)
        .await?;
    }

    let now = Utc::now();

    for item in DEMO_ACTIVITIES {
        let organizer_id: Uuid =
            sqlx::query_scalar("SELECT id FROM organizer_profiles WHERE slug = $1")
                .bind(item.organizer_slug)
                .fetch_one(&mut *tx)
                .await
                .with_context(|| format!("missing organizer slug '{}'", item.organizer_slug))?;

        let category_id: Uuid = sqlx::query_scalar("SELECT id FROM categories WHERE slug = $1")
            .bind(item.category_slug)
            .fetch_one(&mut *tx)
            .await
            .with_context(|| format!("missing category slug '{}'", item.category_slug))?;

        let activity_id: Uuid = sqlx::query_scalar(
            "INSERT INTO activities (
                organizer_id, category_id, slug, title, summary, description,
                status, delivery_mode, locale, currency, price_minor, price_unit,
                min_age_years, max_age_years, country_code, city, district, address_line,
                timezone, cover_image_url, is_featured, published_at
             ) VALUES (
                $1, $2, $3, $4, $5, $6,
                'published', $7, 'pl', 'PLN', $8, $9,
                $10, $11, 'PL', $12, $13, $14,
                'Europe/Warsaw', $15, $16, NOW()
             )
             ON CONFLICT (slug) DO UPDATE SET
                title = EXCLUDED.title,
                summary = EXCLUDED.summary,
                description = EXCLUDED.description,
                delivery_mode = EXCLUDED.delivery_mode,
                price_minor = EXCLUDED.price_minor,
                price_unit = EXCLUDED.price_unit,
                min_age_years = EXCLUDED.min_age_years,
                max_age_years = EXCLUDED.max_age_years,
                city = EXCLUDED.city,
                district = EXCLUDED.district,
                address_line = EXCLUDED.address_line,
                cover_image_url = EXCLUDED.cover_image_url,
                is_featured = EXCLUDED.is_featured
             RETURNING id",
        )
        .bind(organizer_id)
        .bind(category_id)
        .bind(item.slug)
        .bind(item.title)
        .bind(item.summary)
        .bind(item.description)
        .bind(item.delivery_mode)
        .bind(item.price_minor)
        .bind(item.price_unit)
        .bind(item.min_age)
        .bind(item.max_age)
        .bind(item.city)
        .bind(item.district)
        .bind(item.address_line)
        .bind(item.cover_image_url)
        .bind(item.is_featured)
        .fetch_one(&mut *tx)
        .await?;

        let group_id: Uuid = match sqlx::query_scalar::<_, Uuid>(
            "SELECT id FROM activity_groups WHERE activity_id = $1 AND name = $2",
        )
        .bind(activity_id)
        .bind(item.group_name)
        .fetch_optional(&mut *tx)
        .await?
        {
            Some(id) => id,
            None => {
                sqlx::query_scalar::<_, Uuid>(
                    "INSERT INTO activity_groups (activity_id, name, schedule_label, capacity, starts_on, is_active)
                     VALUES ($1, $2, $3, $4, CURRENT_DATE, TRUE)
                     RETURNING id",
                )
                .bind(activity_id)
                .bind(item.group_name)
                .bind(item.schedule_label)
                .bind(item.capacity)
                .fetch_one(&mut *tx)
                .await?
            }
        };

        let existing_upcoming: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM activity_sessions
             WHERE group_id = $1 AND status = 'scheduled' AND starts_at > NOW()",
        )
        .bind(group_id)
        .fetch_one(&mut *tx)
        .await?;

        if existing_upcoming == 0 {
            for week_idx in 0..4_i64 {
                let day_offset = item.first_session_in_days + week_idx * 7;
                let base_day = (now + Duration::days(day_offset))
                    .date_naive()
                    .and_hms_opt(item.session_hour_utc as u32, 0, 0)
                    .expect("valid seed session hour")
                    .and_utc();
                let ends_at = base_day + Duration::minutes(item.duration_minutes);

                sqlx::query(
                    "INSERT INTO activity_sessions (group_id, starts_at, ends_at, status)
                     VALUES ($1, $2, $3, 'scheduled')",
                )
                .bind(group_id)
                .bind(base_day)
                .bind(ends_at)
                .execute(&mut *tx)
                .await?;
            }
        }
    }

    tx.commit()
        .await
        .context("failed to commit dev seed transaction")?;

    Ok(())
}
