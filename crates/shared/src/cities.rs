//! Curated Polish cities dataset with geographic coordinates and
//! diacritic-insensitive search / Haversine distance helpers.

/// Static Polish city entry with coordinates (WGS-84).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PolishCity {
    pub name: &'static str,
    pub voivodeship: &'static str,
    pub lat: f64,
    pub lon: f64,
}

/// Normalizes text for Polish diacritic-insensitive matching (mirrors SQL `normalize_pl_search`).
pub fn normalize_pl(input: &str) -> String {
    input
        .trim()
        .chars()
        .map(|ch| match ch {
            'ą' | 'Ą' => 'a',
            'ć' | 'Ć' => 'c',
            'ę' | 'Ę' => 'e',
            'ł' | 'Ł' => 'l',
            'ń' | 'Ń' => 'n',
            'ó' | 'Ó' => 'o',
            'ś' | 'Ś' => 's',
            'ź' | 'Ź' | 'ż' | 'Ż' => 'z',
            other => other.to_ascii_lowercase(),
        })
        .collect()
}

/// Great-circle distance in kilometers between two WGS-84 coordinates.
pub fn haversine_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    const EARTH_RADIUS_KM: f64 = 6371.0;
    let d_lat = (lat2 - lat1).to_radians();
    let d_lon = (lon2 - lon1).to_radians();
    let a = (d_lat / 2.0).sin().powi(2)
        + lat1.to_radians().cos() * lat2.to_radians().cos() * (d_lon / 2.0).sin().powi(2);
    let c = 2.0 * a.sqrt().min(1.0).asin();
    EARTH_RADIUS_KM * c
}

/// Looks up coordinates for a Polish city name (diacritic- and case-insensitive).
pub fn find_city_coords(city: &str) -> Option<(f64, f64)> {
    let needle = normalize_pl(city);
    if needle.is_empty() {
        return None;
    }
    POLISH_CITIES
        .iter()
        .find(|c| normalize_pl(c.name) == needle)
        .map(|c| (c.lat, c.lon))
}

/// Finds Polish cities matching `query` (requires at least 2 characters after trimming).
/// Prefix matches are returned before substring matches.
pub fn search_polish_cities(query: &str, limit: usize) -> Vec<&'static PolishCity> {
    let needle = normalize_pl(query);
    if needle.chars().count() < 2 || limit == 0 {
        return Vec::new();
    }

    let mut prefix_matches = Vec::new();
    let mut contains_matches = Vec::new();

    for city in POLISH_CITIES {
        let norm = normalize_pl(city.name);
        if norm.starts_with(&needle) {
            prefix_matches.push(city);
        } else if norm.contains(&needle) {
            contains_matches.push(city);
        }
    }

    prefix_matches.extend(contains_matches);
    prefix_matches.truncate(limit);
    prefix_matches
}

/// Curated list of Polish cities and major suburban/powiat towns ordered by population / relevance.
pub const POLISH_CITIES: &[PolishCity] = &[
    // Major cities & voivodeship capitals
    PolishCity {
        name: "Warszawa",
        voivodeship: "mazowieckie",
        lat: 52.2297,
        lon: 21.0122,
    },
    PolishCity {
        name: "Kraków",
        voivodeship: "małopolskie",
        lat: 50.0647,
        lon: 19.9450,
    },
    PolishCity {
        name: "Wrocław",
        voivodeship: "dolnośląskie",
        lat: 51.1079,
        lon: 17.0385,
    },
    PolishCity {
        name: "Łódź",
        voivodeship: "łódzkie",
        lat: 51.7592,
        lon: 19.4560,
    },
    PolishCity {
        name: "Poznań",
        voivodeship: "wielkopolskie",
        lat: 52.4064,
        lon: 16.9252,
    },
    PolishCity {
        name: "Gdańsk",
        voivodeship: "pomorskie",
        lat: 54.3520,
        lon: 18.6466,
    },
    PolishCity {
        name: "Szczecin",
        voivodeship: "zachodniopomorskie",
        lat: 53.4285,
        lon: 14.5528,
    },
    PolishCity {
        name: "Bydgoszcz",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.1235,
        lon: 18.0084,
    },
    PolishCity {
        name: "Lublin",
        voivodeship: "lubelskie",
        lat: 51.2465,
        lon: 22.5684,
    },
    PolishCity {
        name: "Białystok",
        voivodeship: "podlaskie",
        lat: 53.1325,
        lon: 23.1688,
    },
    PolishCity {
        name: "Katowice",
        voivodeship: "śląskie",
        lat: 50.2649,
        lon: 19.0238,
    },
    PolishCity {
        name: "Gdynia",
        voivodeship: "pomorskie",
        lat: 54.5189,
        lon: 18.5305,
    },
    PolishCity {
        name: "Częstochowa",
        voivodeship: "śląskie",
        lat: 50.8118,
        lon: 19.1203,
    },
    PolishCity {
        name: "Radom",
        voivodeship: "mazowieckie",
        lat: 51.4027,
        lon: 21.1471,
    },
    PolishCity {
        name: "Rzeszów",
        voivodeship: "podkarpackie",
        lat: 50.0412,
        lon: 21.9991,
    },
    PolishCity {
        name: "Toruń",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.0138,
        lon: 18.5984,
    },
    PolishCity {
        name: "Sosnowiec",
        voivodeship: "śląskie",
        lat: 50.2863,
        lon: 19.1041,
    },
    PolishCity {
        name: "Kielce",
        voivodeship: "świętokrzyskie",
        lat: 50.8661,
        lon: 20.6286,
    },
    PolishCity {
        name: "Gliwice",
        voivodeship: "śląskie",
        lat: 50.2945,
        lon: 18.6714,
    },
    PolishCity {
        name: "Olsztyn",
        voivodeship: "warmińsko-mazurskie",
        lat: 53.7784,
        lon: 20.4801,
    },
    PolishCity {
        name: "Zabrze",
        voivodeship: "śląskie",
        lat: 50.3249,
        lon: 18.7857,
    },
    PolishCity {
        name: "Bielsko-Biała",
        voivodeship: "śląskie",
        lat: 49.8224,
        lon: 19.0444,
    },
    PolishCity {
        name: "Bytom",
        voivodeship: "śląskie",
        lat: 50.3484,
        lon: 18.9157,
    },
    PolishCity {
        name: "Zielona Góra",
        voivodeship: "lubuskie",
        lat: 51.9356,
        lon: 15.5062,
    },
    PolishCity {
        name: "Rybnik",
        voivodeship: "śląskie",
        lat: 50.1022,
        lon: 18.5463,
    },
    PolishCity {
        name: "Ruda Śląska",
        voivodeship: "śląskie",
        lat: 50.2584,
        lon: 18.8563,
    },
    PolishCity {
        name: "Opole",
        voivodeship: "opolskie",
        lat: 50.6751,
        lon: 17.9213,
    },
    PolishCity {
        name: "Tychy",
        voivodeship: "śląskie",
        lat: 50.1372,
        lon: 18.9664,
    },
    PolishCity {
        name: "Gorzów Wielkopolski",
        voivodeship: "lubuskie",
        lat: 52.7325,
        lon: 15.2369,
    },
    PolishCity {
        name: "Elbląg",
        voivodeship: "warmińsko-mazurskie",
        lat: 54.1522,
        lon: 19.4088,
    },
    PolishCity {
        name: "Płock",
        voivodeship: "mazowieckie",
        lat: 52.5463,
        lon: 19.7065,
    },
    PolishCity {
        name: "Dąbrowa Górnicza",
        voivodeship: "śląskie",
        lat: 50.3217,
        lon: 19.1949,
    },
    PolishCity {
        name: "Wałbrzych",
        voivodeship: "dolnośląskie",
        lat: 50.7714,
        lon: 16.2843,
    },
    PolishCity {
        name: "Włocławek",
        voivodeship: "kujawsko-pomorskie",
        lat: 52.6483,
        lon: 19.0677,
    },
    PolishCity {
        name: "Tarnów",
        voivodeship: "małopolskie",
        lat: 50.0121,
        lon: 20.9858,
    },
    PolishCity {
        name: "Chorzów",
        voivodeship: "śląskie",
        lat: 50.2975,
        lon: 18.9546,
    },
    PolishCity {
        name: "Koszalin",
        voivodeship: "zachodniopomorskie",
        lat: 54.1943,
        lon: 16.1715,
    },
    PolishCity {
        name: "Kalisz",
        voivodeship: "wielkopolskie",
        lat: 51.7673,
        lon: 18.0853,
    },
    PolishCity {
        name: "Legnica",
        voivodeship: "dolnośląskie",
        lat: 51.2070,
        lon: 16.1553,
    },
    PolishCity {
        name: "Grudziądz",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.4837,
        lon: 18.7536,
    },
    PolishCity {
        name: "Jaworzno",
        voivodeship: "śląskie",
        lat: 50.2053,
        lon: 19.2750,
    },
    PolishCity {
        name: "Słupsk",
        voivodeship: "pomorskie",
        lat: 54.4641,
        lon: 17.0285,
    },
    PolishCity {
        name: "Jastrzębie-Zdrój",
        voivodeship: "śląskie",
        lat: 49.9489,
        lon: 18.5999,
    },
    PolishCity {
        name: "Nowy Sącz",
        voivodeship: "małopolskie",
        lat: 49.6250,
        lon: 20.6970,
    },
    PolishCity {
        name: "Jelenia Góra",
        voivodeship: "dolnośląskie",
        lat: 50.9044,
        lon: 15.7194,
    },
    PolishCity {
        name: "Siedlce",
        voivodeship: "mazowieckie",
        lat: 52.1677,
        lon: 22.2901,
    },
    PolishCity {
        name: "Mysłowice",
        voivodeship: "śląskie",
        lat: 50.2080,
        lon: 19.1661,
    },
    PolishCity {
        name: "Konin",
        voivodeship: "wielkopolskie",
        lat: 52.2230,
        lon: 18.2511,
    },
    PolishCity {
        name: "Piła",
        voivodeship: "wielkopolskie",
        lat: 53.1514,
        lon: 16.7378,
    },
    PolishCity {
        name: "Piotrków Trybunalski",
        voivodeship: "łódzkie",
        lat: 51.4052,
        lon: 19.7030,
    },
    PolishCity {
        name: "Inowrocław",
        voivodeship: "kujawsko-pomorskie",
        lat: 52.7931,
        lon: 18.2636,
    },
    PolishCity {
        name: "Lubin",
        voivodeship: "dolnośląskie",
        lat: 51.3976,
        lon: 16.2015,
    },
    PolishCity {
        name: "Ostrów Wielkopolski",
        voivodeship: "wielkopolskie",
        lat: 51.6550,
        lon: 17.8069,
    },
    PolishCity {
        name: "Suwałki",
        voivodeship: "podlaskie",
        lat: 54.1115,
        lon: 22.9308,
    },
    PolishCity {
        name: "Stargard",
        voivodeship: "zachodniopomorskie",
        lat: 53.3366,
        lon: 15.0504,
    },
    PolishCity {
        name: "Gniezno",
        voivodeship: "wielkopolskie",
        lat: 52.5349,
        lon: 17.5826,
    },
    PolishCity {
        name: "Ostrowiec Świętokrzyski",
        voivodeship: "świętokrzyskie",
        lat: 50.9293,
        lon: 21.3853,
    },
    PolishCity {
        name: "Siemianowice Śląskie",
        voivodeship: "śląskie",
        lat: 50.3270,
        lon: 19.0289,
    },
    PolishCity {
        name: "Głogów",
        voivodeship: "dolnośląskie",
        lat: 51.6636,
        lon: 16.0845,
    },
    PolishCity {
        name: "Pabianice",
        voivodeship: "łódzkie",
        lat: 51.6644,
        lon: 19.3547,
    },
    PolishCity {
        name: "Leszno",
        voivodeship: "wielkopolskie",
        lat: 51.8419,
        lon: 16.5749,
    },
    PolishCity {
        name: "Żory",
        voivodeship: "śląskie",
        lat: 50.0454,
        lon: 18.6944,
    },
    PolishCity {
        name: "Zamość",
        voivodeship: "lubelskie",
        lat: 50.7231,
        lon: 23.2520,
    },
    PolishCity {
        name: "Pruszków",
        voivodeship: "mazowieckie",
        lat: 52.1706,
        lon: 20.8120,
    },
    PolishCity {
        name: "Łomża",
        voivodeship: "podlaskie",
        lat: 53.1781,
        lon: 22.0590,
    },
    PolishCity {
        name: "Ełk",
        voivodeship: "warmińsko-mazurskie",
        lat: 53.8281,
        lon: 22.3647,
    },
    PolishCity {
        name: "Tomaszów Mazowiecki",
        voivodeship: "łódzkie",
        lat: 51.5313,
        lon: 20.0086,
    },
    PolishCity {
        name: "Chełm",
        voivodeship: "lubelskie",
        lat: 51.1431,
        lon: 23.4712,
    },
    PolishCity {
        name: "Mielec",
        voivodeship: "podkarpackie",
        lat: 50.2871,
        lon: 21.4239,
    },
    PolishCity {
        name: "Kędzierzyn-Koźle",
        voivodeship: "opolskie",
        lat: 50.3498,
        lon: 18.2261,
    },
    PolishCity {
        name: "Przemyśl",
        voivodeship: "podkarpackie",
        lat: 49.7839,
        lon: 22.7678,
    },
    PolishCity {
        name: "Stalowa Wola",
        voivodeship: "podkarpackie",
        lat: 50.5826,
        lon: 22.0536,
    },
    PolishCity {
        name: "Tczew",
        voivodeship: "pomorskie",
        lat: 54.0924,
        lon: 18.7779,
    },
    PolishCity {
        name: "Biała Podlaska",
        voivodeship: "lubelskie",
        lat: 52.0324,
        lon: 23.1165,
    },
    PolishCity {
        name: "Bełchatów",
        voivodeship: "łódzkie",
        lat: 51.3688,
        lon: 19.3567,
    },
    PolishCity {
        name: "Świdnica",
        voivodeship: "dolnośląskie",
        lat: 50.8438,
        lon: 16.4886,
    },
    PolishCity {
        name: "Będzin",
        voivodeship: "śląskie",
        lat: 50.3239,
        lon: 19.1292,
    },
    PolishCity {
        name: "Zgierz",
        voivodeship: "łódzkie",
        lat: 51.8551,
        lon: 19.4062,
    },
    PolishCity {
        name: "Piekary Śląskie",
        voivodeship: "śląskie",
        lat: 50.3827,
        lon: 18.9478,
    },
    PolishCity {
        name: "Racibórz",
        voivodeship: "śląskie",
        lat: 50.0919,
        lon: 18.2194,
    },
    PolishCity {
        name: "Legionowo",
        voivodeship: "mazowieckie",
        lat: 52.4017,
        lon: 20.9270,
    },
    PolishCity {
        name: "Ostrołęka",
        voivodeship: "mazowieckie",
        lat: 53.0842,
        lon: 21.5754,
    },
    PolishCity {
        name: "Świętochłowice",
        voivodeship: "śląskie",
        lat: 50.2921,
        lon: 18.9182,
    },
    PolishCity {
        name: "Wejherowo",
        voivodeship: "pomorskie",
        lat: 54.6057,
        lon: 18.2356,
    },
    PolishCity {
        name: "Zawiercie",
        voivodeship: "śląskie",
        lat: 50.4877,
        lon: 19.4168,
    },
    PolishCity {
        name: "Skierniewice",
        voivodeship: "łódzkie",
        lat: 51.9548,
        lon: 20.1584,
    },
    PolishCity {
        name: "Starachowice",
        voivodeship: "świętokrzyskie",
        lat: 51.0372,
        lon: 21.0713,
    },
    PolishCity {
        name: "Wodzisław Śląski",
        voivodeship: "śląskie",
        lat: 50.0024,
        lon: 18.4631,
    },
    PolishCity {
        name: "Starogard Gdański",
        voivodeship: "pomorskie",
        lat: 53.9631,
        lon: 18.5262,
    },
    PolishCity {
        name: "Puławy",
        voivodeship: "lubelskie",
        lat: 51.4166,
        lon: 21.9694,
    },
    PolishCity {
        name: "Tarnobrzeg",
        voivodeship: "podkarpackie",
        lat: 50.5730,
        lon: 21.6794,
    },
    PolishCity {
        name: "Kołobrzeg",
        voivodeship: "zachodniopomorskie",
        lat: 54.1759,
        lon: 15.5833,
    },
    PolishCity {
        name: "Krosno",
        voivodeship: "podkarpackie",
        lat: 49.6887,
        lon: 21.7706,
    },
    PolishCity {
        name: "Radomsko",
        voivodeship: "łódzkie",
        lat: 51.0669,
        lon: 19.4447,
    },
    PolishCity {
        name: "Otwock",
        voivodeship: "mazowieckie",
        lat: 52.1058,
        lon: 21.2613,
    },
    PolishCity {
        name: "Skarżysko-Kamienna",
        voivodeship: "świętokrzyskie",
        lat: 51.1131,
        lon: 20.8712,
    },
    PolishCity {
        name: "Ciechanów",
        voivodeship: "mazowieckie",
        lat: 52.8818,
        lon: 20.6106,
    },
    PolishCity {
        name: "Kutno",
        voivodeship: "łódzkie",
        lat: 52.2306,
        lon: 19.3642,
    },
    PolishCity {
        name: "Sieradz",
        voivodeship: "łódzkie",
        lat: 51.5956,
        lon: 18.7303,
    },
    PolishCity {
        name: "Zduńska Wola",
        voivodeship: "łódzkie",
        lat: 51.6001,
        lon: 18.9389,
    },
    PolishCity {
        name: "Świnoujście",
        voivodeship: "zachodniopomorskie",
        lat: 53.9105,
        lon: 14.2471,
    },
    PolishCity {
        name: "Żyrardów",
        voivodeship: "mazowieckie",
        lat: 52.0488,
        lon: 20.4460,
    },
    PolishCity {
        name: "Bolesławiec",
        voivodeship: "dolnośląskie",
        lat: 51.2636,
        lon: 15.5675,
    },
    PolishCity {
        name: "Nowa Sól",
        voivodeship: "lubuskie",
        lat: 51.8058,
        lon: 15.7166,
    },
    PolishCity {
        name: "Knurów",
        voivodeship: "śląskie",
        lat: 50.2223,
        lon: 18.6708,
    },
    PolishCity {
        name: "Oświęcim",
        voivodeship: "małopolskie",
        lat: 50.0344,
        lon: 19.2104,
    },
    PolishCity {
        name: "Sopot",
        voivodeship: "pomorskie",
        lat: 54.4416,
        lon: 18.5601,
    },
    PolishCity {
        name: "Piaseczno",
        voivodeship: "mazowieckie",
        lat: 52.0733,
        lon: 21.0269,
    },
    PolishCity {
        name: "Rumia",
        voivodeship: "pomorskie",
        lat: 54.5712,
        lon: 18.3879,
    },
    PolishCity {
        name: "Marki",
        voivodeship: "mazowieckie",
        lat: 52.3264,
        lon: 21.1066,
    },
    PolishCity {
        name: "Ząbki",
        voivodeship: "mazowieckie",
        lat: 52.2928,
        lon: 21.1165,
    },
    PolishCity {
        name: "Wołomin",
        voivodeship: "mazowieckie",
        lat: 52.3489,
        lon: 21.2428,
    },
    PolishCity {
        name: "Mińsk Mazowiecki",
        voivodeship: "mazowieckie",
        lat: 52.1794,
        lon: 21.5725,
    },
    PolishCity {
        name: "Grodzisk Mazowiecki",
        voivodeship: "mazowieckie",
        lat: 52.1095,
        lon: 20.6256,
    },
    PolishCity {
        name: "Nowy Dwór Mazowiecki",
        voivodeship: "mazowieckie",
        lat: 52.4317,
        lon: 20.7165,
    },
    PolishCity {
        name: "Sochaczew",
        voivodeship: "mazowieckie",
        lat: 52.2292,
        lon: 20.2382,
    },
    PolishCity {
        name: "Wyszków",
        voivodeship: "mazowieckie",
        lat: 52.5928,
        lon: 21.4584,
    },
    PolishCity {
        name: "Konstancin-Jeziorna",
        voivodeship: "mazowieckie",
        lat: 52.0846,
        lon: 21.1128,
    },
    PolishCity {
        name: "Józefów",
        voivodeship: "mazowieckie",
        lat: 52.1355,
        lon: 21.2305,
    },
    PolishCity {
        name: "Kobyłka",
        voivodeship: "mazowieckie",
        lat: 52.3396,
        lon: 21.1965,
    },
    PolishCity {
        name: "Piastów",
        voivodeship: "mazowieckie",
        lat: 52.1835,
        lon: 20.8408,
    },
    PolishCity {
        name: "Łomianki",
        voivodeship: "mazowieckie",
        lat: 52.3381,
        lon: 20.8856,
    },
    PolishCity {
        name: "Milanówek",
        voivodeship: "mazowieckie",
        lat: 52.1243,
        lon: 20.6669,
    },
    PolishCity {
        name: "Mława",
        voivodeship: "mazowieckie",
        lat: 53.1125,
        lon: 20.3849,
    },
    PolishCity {
        name: "Płońsk",
        voivodeship: "mazowieckie",
        lat: 52.6231,
        lon: 20.3755,
    },
    PolishCity {
        name: "Pułtusk",
        voivodeship: "mazowieckie",
        lat: 52.7031,
        lon: 21.0843,
    },
    PolishCity {
        name: "Garwolin",
        voivodeship: "mazowieckie",
        lat: 51.8981,
        lon: 21.6152,
    },
    // Małopolska
    PolishCity {
        name: "Wieliczka",
        voivodeship: "małopolskie",
        lat: 49.9871,
        lon: 20.0648,
    },
    PolishCity {
        name: "Skawina",
        voivodeship: "małopolskie",
        lat: 49.9751,
        lon: 19.8286,
    },
    PolishCity {
        name: "Niepołomice",
        voivodeship: "małopolskie",
        lat: 50.0341,
        lon: 20.2175,
    },
    PolishCity {
        name: "Zakopane",
        voivodeship: "małopolskie",
        lat: 49.2992,
        lon: 19.9496,
    },
    PolishCity {
        name: "Nowy Targ",
        voivodeship: "małopolskie",
        lat: 49.4778,
        lon: 20.0323,
    },
    PolishCity {
        name: "Bochnia",
        voivodeship: "małopolskie",
        lat: 49.9690,
        lon: 20.4303,
    },
    PolishCity {
        name: "Brzesko",
        voivodeship: "małopolskie",
        lat: 49.9692,
        lon: 20.6061,
    },
    PolishCity {
        name: "Chrzanów",
        voivodeship: "małopolskie",
        lat: 50.1355,
        lon: 19.4020,
    },
    PolishCity {
        name: "Olkusz",
        voivodeship: "małopolskie",
        lat: 50.2811,
        lon: 19.5653,
    },
    PolishCity {
        name: "Wadowice",
        voivodeship: "małopolskie",
        lat: 49.8832,
        lon: 19.4932,
    },
    PolishCity {
        name: "Andrychów",
        voivodeship: "małopolskie",
        lat: 49.8549,
        lon: 19.3422,
    },
    PolishCity {
        name: "Myślenice",
        voivodeship: "małopolskie",
        lat: 49.8331,
        lon: 19.9408,
    },
    PolishCity {
        name: "Gorlice",
        voivodeship: "małopolskie",
        lat: 49.6544,
        lon: 21.1597,
    },
    PolishCity {
        name: "Limanowa",
        voivodeship: "małopolskie",
        lat: 49.7077,
        lon: 20.4227,
    },
    PolishCity {
        name: "Trzebinia",
        voivodeship: "małopolskie",
        lat: 50.1596,
        lon: 19.4706,
    },
    // Pomorze
    PolishCity {
        name: "Reda",
        voivodeship: "pomorskie",
        lat: 54.6053,
        lon: 18.3472,
    },
    PolishCity {
        name: "Pruszcz Gdański",
        voivodeship: "pomorskie",
        lat: 54.2621,
        lon: 18.6363,
    },
    PolishCity {
        name: "Chojnice",
        voivodeship: "pomorskie",
        lat: 53.6967,
        lon: 17.5570,
    },
    PolishCity {
        name: "Malbork",
        voivodeship: "pomorskie",
        lat: 54.0359,
        lon: 19.0266,
    },
    PolishCity {
        name: "Kwidzyn",
        voivodeship: "pomorskie",
        lat: 53.7252,
        lon: 18.9310,
    },
    PolishCity {
        name: "Lębork",
        voivodeship: "pomorskie",
        lat: 54.5392,
        lon: 17.7501,
    },
    PolishCity {
        name: "Kartuzy",
        voivodeship: "pomorskie",
        lat: 54.3344,
        lon: 18.2036,
    },
    PolishCity {
        name: "Kościerzyna",
        voivodeship: "pomorskie",
        lat: 54.1219,
        lon: 17.9813,
    },
    PolishCity {
        name: "Puck",
        voivodeship: "pomorskie",
        lat: 54.7176,
        lon: 18.4084,
    },
    PolishCity {
        name: "Władysławowo",
        voivodeship: "pomorskie",
        lat: 54.7909,
        lon: 18.4010,
    },
    PolishCity {
        name: "Bytów",
        voivodeship: "pomorskie",
        lat: 54.1707,
        lon: 17.4910,
    },
    PolishCity {
        name: "Ustka",
        voivodeship: "pomorskie",
        lat: 54.5805,
        lon: 16.8619,
    },
    // Wielkopolska
    PolishCity {
        name: "Swarzędz",
        voivodeship: "wielkopolskie",
        lat: 52.4111,
        lon: 17.0782,
    },
    PolishCity {
        name: "Luboń",
        voivodeship: "wielkopolskie",
        lat: 52.3456,
        lon: 16.8856,
    },
    PolishCity {
        name: "Września",
        voivodeship: "wielkopolskie",
        lat: 52.3251,
        lon: 17.5652,
    },
    PolishCity {
        name: "Śrem",
        voivodeship: "wielkopolskie",
        lat: 52.0887,
        lon: 17.0151,
    },
    PolishCity {
        name: "Jarocin",
        voivodeship: "wielkopolskie",
        lat: 51.9727,
        lon: 17.5026,
    },
    PolishCity {
        name: "Krotoszyn",
        voivodeship: "wielkopolskie",
        lat: 51.6987,
        lon: 17.4372,
    },
    PolishCity {
        name: "Turek",
        voivodeship: "wielkopolskie",
        lat: 52.0156,
        lon: 18.5006,
    },
    PolishCity {
        name: "Koło",
        voivodeship: "wielkopolskie",
        lat: 52.2003,
        lon: 18.6387,
    },
    PolishCity {
        name: "Wągrowiec",
        voivodeship: "wielkopolskie",
        lat: 52.8087,
        lon: 17.1995,
    },
    PolishCity {
        name: "Rawicz",
        voivodeship: "wielkopolskie",
        lat: 51.6092,
        lon: 16.8576,
    },
    PolishCity {
        name: "Gostyń",
        voivodeship: "wielkopolskie",
        lat: 51.8794,
        lon: 17.0125,
    },
    PolishCity {
        name: "Szamotuły",
        voivodeship: "wielkopolskie",
        lat: 52.6122,
        lon: 16.5784,
    },
    PolishCity {
        name: "Środa Wielkopolska",
        voivodeship: "wielkopolskie",
        lat: 52.2286,
        lon: 17.2756,
    },
    PolishCity {
        name: "Kórnik",
        voivodeship: "wielkopolskie",
        lat: 52.2448,
        lon: 17.0987,
    },
    PolishCity {
        name: "Mosina",
        voivodeship: "wielkopolskie",
        lat: 52.2456,
        lon: 16.8469,
    },
    PolishCity {
        name: "Kościan",
        voivodeship: "wielkopolskie",
        lat: 52.0883,
        lon: 16.6487,
    },
    PolishCity {
        name: "Nowy Tomyśl",
        voivodeship: "wielkopolskie",
        lat: 52.3183,
        lon: 16.1333,
    },
    // Dolny Śląsk
    PolishCity {
        name: "Oleśnica",
        voivodeship: "dolnośląskie",
        lat: 51.2131,
        lon: 17.3831,
    },
    PolishCity {
        name: "Oława",
        voivodeship: "dolnośląskie",
        lat: 50.9461,
        lon: 17.2926,
    },
    PolishCity {
        name: "Dzierżoniów",
        voivodeship: "dolnośląskie",
        lat: 50.7281,
        lon: 16.6512,
    },
    PolishCity {
        name: "Kłodzko",
        voivodeship: "dolnośląskie",
        lat: 50.4349,
        lon: 16.6615,
    },
    PolishCity {
        name: "Polkowice",
        voivodeship: "dolnośląskie",
        lat: 51.5008,
        lon: 16.0717,
    },
    PolishCity {
        name: "Jawor",
        voivodeship: "dolnośląskie",
        lat: 51.0519,
        lon: 16.1950,
    },
    PolishCity {
        name: "Kamienna Góra",
        voivodeship: "dolnośląskie",
        lat: 50.7834,
        lon: 16.0309,
    },
    PolishCity {
        name: "Zgorzelec",
        voivodeship: "dolnośląskie",
        lat: 51.1494,
        lon: 15.0084,
    },
    PolishCity {
        name: "Lubań",
        voivodeship: "dolnośląskie",
        lat: 51.1202,
        lon: 15.2877,
    },
    PolishCity {
        name: "Trzebnica",
        voivodeship: "dolnośląskie",
        lat: 51.3095,
        lon: 17.0633,
    },
    PolishCity {
        name: "Środa Śląska",
        voivodeship: "dolnośląskie",
        lat: 51.1636,
        lon: 16.5951,
    },
    PolishCity {
        name: "Siechnice",
        voivodeship: "dolnośląskie",
        lat: 51.0339,
        lon: 17.1477,
    },
    PolishCity {
        name: "Kąty Wrocławskie",
        voivodeship: "dolnośląskie",
        lat: 51.0309,
        lon: 16.7676,
    },
    PolishCity {
        name: "Bielawa",
        voivodeship: "dolnośląskie",
        lat: 50.6908,
        lon: 16.6231,
    },
    // Śląsk
    PolishCity {
        name: "Mikołów",
        voivodeship: "śląskie",
        lat: 50.1725,
        lon: 18.9037,
    },
    PolishCity {
        name: "Cieszyn",
        voivodeship: "śląskie",
        lat: 49.7490,
        lon: 18.6331,
    },
    PolishCity {
        name: "Czechowice-Dziedzice",
        voivodeship: "śląskie",
        lat: 49.9135,
        lon: 19.0044,
    },
    PolishCity {
        name: "Żywiec",
        voivodeship: "śląskie",
        lat: 49.6853,
        lon: 19.1924,
    },
    PolishCity {
        name: "Pszczyna",
        voivodeship: "śląskie",
        lat: 49.9781,
        lon: 18.9420,
    },
    PolishCity {
        name: "Tarnowskie Góry",
        voivodeship: "śląskie",
        lat: 50.4443,
        lon: 18.8559,
    },
    PolishCity {
        name: "Czeladź",
        voivodeship: "śląskie",
        lat: 50.3175,
        lon: 19.0708,
    },
    PolishCity {
        name: "Lubliniec",
        voivodeship: "śląskie",
        lat: 50.6687,
        lon: 18.6844,
    },
    PolishCity {
        name: "Myszków",
        voivodeship: "śląskie",
        lat: 50.5761,
        lon: 19.3257,
    },
    PolishCity {
        name: "Bieruń",
        voivodeship: "śląskie",
        lat: 50.0897,
        lon: 19.0928,
    },
    PolishCity {
        name: "Łaziska Górne",
        voivodeship: "śląskie",
        lat: 50.1539,
        lon: 18.8442,
    },
    // Lubelskie
    PolishCity {
        name: "Świdnik",
        voivodeship: "lubelskie",
        lat: 51.2191,
        lon: 22.6966,
    },
    PolishCity {
        name: "Kraśnik",
        voivodeship: "lubelskie",
        lat: 50.9234,
        lon: 22.2268,
    },
    PolishCity {
        name: "Łuków",
        voivodeship: "lubelskie",
        lat: 51.9267,
        lon: 22.3822,
    },
    PolishCity {
        name: "Biłgoraj",
        voivodeship: "lubelskie",
        lat: 50.5408,
        lon: 22.7219,
    },
    PolishCity {
        name: "Lubartów",
        voivodeship: "lubelskie",
        lat: 51.4622,
        lon: 22.6085,
    },
    PolishCity {
        name: "Łęczna",
        voivodeship: "lubelskie",
        lat: 51.3014,
        lon: 22.8794,
    },
    PolishCity {
        name: "Tomaszów Lubelski",
        voivodeship: "lubelskie",
        lat: 50.4475,
        lon: 23.4162,
    },
    PolishCity {
        name: "Hrubieszów",
        voivodeship: "lubelskie",
        lat: 50.8051,
        lon: 23.8925,
    },
    // Podkarpackie
    PolishCity {
        name: "Dębica",
        voivodeship: "podkarpackie",
        lat: 50.0516,
        lon: 21.4114,
    },
    PolishCity {
        name: "Jarosław",
        voivodeship: "podkarpackie",
        lat: 50.0163,
        lon: 22.6778,
    },
    PolishCity {
        name: "Sanok",
        voivodeship: "podkarpackie",
        lat: 49.5557,
        lon: 22.2056,
    },
    PolishCity {
        name: "Jasło",
        voivodeship: "podkarpackie",
        lat: 49.7451,
        lon: 21.4725,
    },
    PolishCity {
        name: "Łańcut",
        voivodeship: "podkarpackie",
        lat: 50.0686,
        lon: 22.2292,
    },
    PolishCity {
        name: "Przeworsk",
        voivodeship: "podkarpackie",
        lat: 50.0592,
        lon: 22.4941,
    },
    PolishCity {
        name: "Nisko",
        voivodeship: "podkarpackie",
        lat: 50.5206,
        lon: 22.1422,
    },
    // Podlaskie
    PolishCity {
        name: "Augustów",
        voivodeship: "podlaskie",
        lat: 53.8434,
        lon: 22.9798,
    },
    PolishCity {
        name: "Bielsk Podlaski",
        voivodeship: "podlaskie",
        lat: 52.7681,
        lon: 23.1920,
    },
    PolishCity {
        name: "Zambrów",
        voivodeship: "podlaskie",
        lat: 52.9854,
        lon: 22.2435,
    },
    PolishCity {
        name: "Grajewo",
        voivodeship: "podlaskie",
        lat: 53.6473,
        lon: 22.4554,
    },
    PolishCity {
        name: "Hajnówka",
        voivodeship: "podlaskie",
        lat: 52.7433,
        lon: 23.5812,
    },
    PolishCity {
        name: "Sokółka",
        voivodeship: "podlaskie",
        lat: 53.4071,
        lon: 23.5023,
    },
    // Warmińsko-mazurskie
    PolishCity {
        name: "Ostróda",
        voivodeship: "warmińsko-mazurskie",
        lat: 53.6967,
        lon: 19.9649,
    },
    PolishCity {
        name: "Iława",
        voivodeship: "warmińsko-mazurskie",
        lat: 53.5964,
        lon: 19.5661,
    },
    PolishCity {
        name: "Giżycko",
        voivodeship: "warmińsko-mazurskie",
        lat: 54.0381,
        lon: 21.7644,
    },
    PolishCity {
        name: "Kętrzyn",
        voivodeship: "warmińsko-mazurskie",
        lat: 54.0769,
        lon: 21.3752,
    },
    PolishCity {
        name: "Bartoszyce",
        voivodeship: "warmińsko-mazurskie",
        lat: 54.2535,
        lon: 20.8082,
    },
    PolishCity {
        name: "Szczytno",
        voivodeship: "warmińsko-mazurskie",
        lat: 53.5626,
        lon: 20.9854,
    },
    PolishCity {
        name: "Mrągowo",
        voivodeship: "warmińsko-mazurskie",
        lat: 53.8644,
        lon: 21.3051,
    },
    PolishCity {
        name: "Działdowo",
        voivodeship: "warmińsko-mazurskie",
        lat: 53.2356,
        lon: 20.1753,
    },
    PolishCity {
        name: "Pisz",
        voivodeship: "warmińsko-mazurskie",
        lat: 53.6274,
        lon: 21.8125,
    },
    // Zachodniopomorskie
    PolishCity {
        name: "Police",
        voivodeship: "zachodniopomorskie",
        lat: 53.5521,
        lon: 14.5714,
    },
    PolishCity {
        name: "Szczecinek",
        voivodeship: "zachodniopomorskie",
        lat: 53.7079,
        lon: 16.6994,
    },
    PolishCity {
        name: "Białogard",
        voivodeship: "zachodniopomorskie",
        lat: 54.0070,
        lon: 15.9875,
    },
    PolishCity {
        name: "Wałcz",
        voivodeship: "zachodniopomorskie",
        lat: 53.2779,
        lon: 16.4712,
    },
    PolishCity {
        name: "Goleniów",
        voivodeship: "zachodniopomorskie",
        lat: 53.5639,
        lon: 14.8286,
    },
    PolishCity {
        name: "Gryfino",
        voivodeship: "zachodniopomorskie",
        lat: 53.2524,
        lon: 14.4883,
    },
    PolishCity {
        name: "Gryfice",
        voivodeship: "zachodniopomorskie",
        lat: 53.9145,
        lon: 15.1986,
    },
    PolishCity {
        name: "Świdwin",
        voivodeship: "zachodniopomorskie",
        lat: 53.7746,
        lon: 15.7773,
    },
    // Kujawsko-pomorskie
    PolishCity {
        name: "Brodnica",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.2597,
        lon: 19.3964,
    },
    PolishCity {
        name: "Świecie",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.4095,
        lon: 18.4475,
    },
    PolishCity {
        name: "Chełmno",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.3486,
        lon: 18.4251,
    },
    PolishCity {
        name: "Nakło nad Notecią",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.1421,
        lon: 17.6018,
    },
    PolishCity {
        name: "Rypin",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.0669,
        lon: 19.4071,
    },
    PolishCity {
        name: "Solec Kujawski",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.0808,
        lon: 18.2233,
    },
    PolishCity {
        name: "Tuchola",
        voivodeship: "kujawsko-pomorskie",
        lat: 53.5879,
        lon: 17.8591,
    },
    // Opolskie
    PolishCity {
        name: "Nysa",
        voivodeship: "opolskie",
        lat: 50.4738,
        lon: 17.3344,
    },
    PolishCity {
        name: "Brzeg",
        voivodeship: "opolskie",
        lat: 50.8608,
        lon: 17.4674,
    },
    PolishCity {
        name: "Kluczbork",
        voivodeship: "opolskie",
        lat: 50.9728,
        lon: 18.2182,
    },
    PolishCity {
        name: "Prudnik",
        voivodeship: "opolskie",
        lat: 50.3210,
        lon: 17.5744,
    },
    PolishCity {
        name: "Strzelce Opolskie",
        voivodeship: "opolskie",
        lat: 50.5108,
        lon: 18.3007,
    },
    PolishCity {
        name: "Krapkowice",
        voivodeship: "opolskie",
        lat: 50.4751,
        lon: 17.9654,
    },
    PolishCity {
        name: "Namysłów",
        voivodeship: "opolskie",
        lat: 51.0769,
        lon: 17.7176,
    },
    // Lubuskie
    PolishCity {
        name: "Żary",
        voivodeship: "lubuskie",
        lat: 51.6421,
        lon: 15.1373,
    },
    PolishCity {
        name: "Żagań",
        voivodeship: "lubuskie",
        lat: 51.6173,
        lon: 15.3149,
    },
    PolishCity {
        name: "Świebodzin",
        voivodeship: "lubuskie",
        lat: 52.2471,
        lon: 15.5339,
    },
    PolishCity {
        name: "Międzyrzecz",
        voivodeship: "lubuskie",
        lat: 52.4446,
        lon: 15.5781,
    },
    PolishCity {
        name: "Kostrzyn nad Odrą",
        voivodeship: "lubuskie",
        lat: 52.5882,
        lon: 14.6644,
    },
    PolishCity {
        name: "Słubice",
        voivodeship: "lubuskie",
        lat: 52.3490,
        lon: 14.5608,
    },
    PolishCity {
        name: "Sulechów",
        voivodeship: "lubuskie",
        lat: 52.0842,
        lon: 15.6203,
    },
    // Świętokrzyskie
    PolishCity {
        name: "Sandomierz",
        voivodeship: "świętokrzyskie",
        lat: 50.6822,
        lon: 21.7490,
    },
    PolishCity {
        name: "Końskie",
        voivodeship: "świętokrzyskie",
        lat: 51.1912,
        lon: 20.4063,
    },
    PolishCity {
        name: "Busko-Zdrój",
        voivodeship: "świętokrzyskie",
        lat: 50.4706,
        lon: 20.7192,
    },
    PolishCity {
        name: "Jędrzejów",
        voivodeship: "świętokrzyskie",
        lat: 50.6394,
        lon: 20.3046,
    },
    PolishCity {
        name: "Staszów",
        voivodeship: "świętokrzyskie",
        lat: 50.5606,
        lon: 21.1666,
    },
    // Łódzkie
    PolishCity {
        name: "Łowicz",
        voivodeship: "łódzkie",
        lat: 52.1066,
        lon: 19.9453,
    },
    PolishCity {
        name: "Opoczno",
        voivodeship: "łódzkie",
        lat: 51.3758,
        lon: 20.2869,
    },
    PolishCity {
        name: "Wieluń",
        voivodeship: "łódzkie",
        lat: 51.2206,
        lon: 18.5699,
    },
    PolishCity {
        name: "Aleksandrów Łódzki",
        voivodeship: "łódzkie",
        lat: 51.8195,
        lon: 19.3044,
    },
    PolishCity {
        name: "Konstantynów Łódzki",
        voivodeship: "łódzkie",
        lat: 51.7478,
        lon: 19.3249,
    },
    PolishCity {
        name: "Ozorków",
        voivodeship: "łódzkie",
        lat: 51.9647,
        lon: 19.2862,
    },
    PolishCity {
        name: "Łask",
        voivodeship: "łódzkie",
        lat: 51.5906,
        lon: 19.1322,
    },
    PolishCity {
        name: "Rawa Mazowiecka",
        voivodeship: "łódzkie",
        lat: 51.7634,
        lon: 20.2535,
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_polish_diacritics() {
        assert_eq!(normalize_pl("Kraków"), "krakow");
        assert_eq!(normalize_pl("Łódź"), "lodz");
        assert_eq!(normalize_pl("Gdańsk"), "gdansk");
        assert_eq!(normalize_pl("Żyrardów"), "zyrardow");
    }

    #[test]
    fn finds_known_city_coords_diacritic_insensitively() {
        assert!(find_city_coords("Krakow").is_some());
        assert!(find_city_coords("Łódź").is_some());
        assert!(find_city_coords("lodz").is_some());
        assert!(find_city_coords("Warszawa").is_some());
        assert!(find_city_coords("NieistniejaceMiasto").is_none());
    }

    #[test]
    fn computes_plausible_haversine_distances() {
        let (w_lat, w_lon) = find_city_coords("Warszawa").unwrap();
        let (p_lat, p_lon) = find_city_coords("Piaseczno").unwrap();
        let (k_lat, k_lon) = find_city_coords("Kraków").unwrap();

        let d_wp = haversine_km(w_lat, w_lon, p_lat, p_lon);
        assert!(d_wp > 14.0 && d_wp < 22.0, "expected ~17 km, got {d_wp}");

        let d_wk = haversine_km(w_lat, w_lon, k_lat, k_lon);
        assert!(d_wk > 240.0 && d_wk < 265.0, "expected ~252 km, got {d_wk}");

        let d_same = haversine_km(w_lat, w_lon, w_lat, w_lon);
        assert!(d_same.abs() < 1e-6);
    }

    #[test]
    fn searches_cities_only_after_two_chars() {
        assert!(search_polish_cities("", 8).is_empty());
        assert!(search_polish_cities("w", 8).is_empty());
        let matches = search_polish_cities("kr", 8);
        assert!(matches.iter().any(|c| c.name == "Kraków"));
        let lodz = search_polish_cities("lo", 8);
        assert!(lodz.iter().any(|c| c.name == "Łódź"));
    }
}
