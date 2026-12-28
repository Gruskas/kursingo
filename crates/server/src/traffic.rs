//! Traffic classification (bot detection, device/browser/OS parsing), path/referrer
//! normalization, and privacy-preserving visitor hashing.

use chrono::Utc;
use sha2::{Digest, Sha256};

const MAX_PATH_LEN: usize = 256;
const MAX_REFERRER_HOST_LEN: usize = 128;
const MAX_UA_SHORT_LEN: usize = 160;

const EXCLUDED_PATH_PREFIXES: &[&str] = &[
    "/admin",
    "/api",
    "/_next",
    "/uploads",
    "/health",
];

const EXCLUDED_EXACT_PATHS: &[&str] = &[
    "/favicon.ico",
    "/favicon.svg",
    "/manifest.webmanifest",
    "/apple-touch-icon.png",
];

const EXCLUDED_ASSET_EXTENSIONS: &[&str] = &[
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    ".svg",
    ".ico",
    ".css",
    ".js",
    ".mjs",
    ".map",
    ".woff",
    ".woff2",
    ".ttf",
    ".eot",
    ".otf",
    ".avif",
    ".mp4",
    ".webm",
];

/// Classification result for an incoming site visit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VisitorClassification {
    pub is_bot: bool,
    pub bot_name: Option<String>,
    pub bot_category: Option<&'static str>,
    pub device_type: &'static str,
    pub browser_family: &'static str,
    pub os_family: &'static str,
}

/// Ordered known-bot signatures: `(needle_lowercase, display_name, category)`.
const BOT_SIGNATURES: &[(&str, &str, &str)] = &[
    // Search engine crawlers
    ("google-inspectiontool", "Google Inspection", "search_engine"),
    ("adsbot-google", "AdsBot Google", "search_engine"),
    ("mediapartners-google", "Google AdSense", "search_engine"),
    ("googlebot", "Googlebot", "search_engine"),
    ("bingpreview", "BingPreview", "search_engine"),
    ("bingbot", "Bingbot", "search_engine"),
    ("msnbot", "MSNBot", "search_engine"),
    ("duckduckbot", "DuckDuckBot", "search_engine"),
    ("yandexbot", "YandexBot", "search_engine"),
    ("baiduspider", "Baiduspider", "search_engine"),
    ("applebot", "Applebot", "search_engine"),
    ("seznambot", "SeznamBot", "search_engine"),
    ("petalbot", "PetalBot", "search_engine"),
    ("qwantify", "Qwantify", "search_engine"),
    ("sogou", "Sogou Spider", "search_engine"),
    ("yahoo! slurp", "Yahoo Slurp", "search_engine"),
    // AI crawlers
    ("gptbot", "GPTBot", "ai_crawler"),
    ("oai-searchbot", "OAI-SearchBot", "ai_crawler"),
    ("chatgpt-user", "ChatGPT-User", "ai_crawler"),
    ("claudebot", "ClaudeBot", "ai_crawler"),
    ("claude-web", "Claude-Web", "ai_crawler"),
    ("anthropic-ai", "Anthropic AI", "ai_crawler"),
    ("perplexitybot", "PerplexityBot", "ai_crawler"),
    ("bytespider", "Bytespider", "ai_crawler"),
    ("ccbot", "Common Crawl (CCBot)", "ai_crawler"),
    ("google-extended", "Google-Extended", "ai_crawler"),
    ("meta-externalagent", "Meta-ExternalAgent", "ai_crawler"),
    ("amazonbot", "Amazonbot", "ai_crawler"),
    ("cohere-ai", "Cohere AI", "ai_crawler"),
    ("diffbot", "Diffbot", "ai_crawler"),
    ("youbot", "YouBot", "ai_crawler"),
    // SEO & uptime monitoring
    ("ahrefsbot", "AhrefsBot", "seo_monitor"),
    ("semrushbot", "SemrushBot", "seo_monitor"),
    ("mj12bot", "Majestic (MJ12bot)", "seo_monitor"),
    ("dotbot", "Moz DotBot", "seo_monitor"),
    ("rogerbot", "Moz Rogerbot", "seo_monitor"),
    ("blexbot", "BLEXBot", "seo_monitor"),
    ("dataforseobot", "DataForSEO", "seo_monitor"),
    ("screaming frog", "Screaming Frog", "seo_monitor"),
    ("uptimerobot", "UptimeRobot", "seo_monitor"),
    ("pingdom", "Pingdom", "seo_monitor"),
    ("statuscake", "StatusCake", "seo_monitor"),
    ("better uptime", "Better Uptime", "seo_monitor"),
    ("betterstack", "Better Stack", "seo_monitor"),
    ("datadog", "Datadog Synthetics", "seo_monitor"),
    ("newrelicpinger", "New Relic Pinger", "seo_monitor"),
    ("site24x7", "Site24x7", "seo_monitor"),
    ("checkly", "Checkly", "seo_monitor"),
    ("gtmetrix", "GTmetrix", "seo_monitor"),
    ("chrome-lighthouse", "Lighthouse", "seo_monitor"),
    ("pagespeed", "PageSpeed Insights", "seo_monitor"),
    // Social link previewers
    ("facebookexternalhit", "Facebook Preview", "social_preview"),
    ("facebot", "Facebot", "social_preview"),
    ("twitterbot", "Twitter/X Bot", "social_preview"),
    ("linkedinbot", "LinkedInBot", "social_preview"),
    ("slackbot", "Slackbot", "social_preview"),
    ("discordbot", "Discordbot", "social_preview"),
    ("telegrambot", "TelegramBot", "social_preview"),
    ("whatsapp", "WhatsApp Preview", "social_preview"),
    ("pinterestbot", "Pinterestbot", "social_preview"),
    ("skypeuripreview", "Skype Preview", "social_preview"),
    ("vkshare", "VK Share", "social_preview"),
    ("embedly", "Embedly", "social_preview"),
    // Headless / browser automation
    ("headlesschrome", "Headless Chrome", "automation"),
    ("playwright", "Playwright", "automation"),
    ("puppeteer", "Puppeteer", "automation"),
    ("selenium", "Selenium", "automation"),
    ("webdriver", "WebDriver", "automation"),
    ("phantomjs", "PhantomJS", "automation"),
    ("cypress", "Cypress", "automation"),
    ("htmlunit", "HtmlUnit", "automation"),
    // HTTP clients, scrapers, and security scanners
    ("curl/", "curl", "http_client"),
    ("wget/", "Wget", "http_client"),
    ("python-requests", "Python Requests", "http_client"),
    ("python-urllib", "Python urllib", "http_client"),
    ("python-httpx", "Python HTTPX", "http_client"),
    ("aiohttp", "Python aiohttp", "http_client"),
    ("scrapy", "Scrapy", "http_client"),
    ("go-http-client", "Go HTTP Client", "http_client"),
    ("axios/", "Axios", "http_client"),
    ("node-fetch", "node-fetch", "http_client"),
    ("undici", "Node.js (undici)", "http_client"),
    ("postmanruntime", "Postman", "http_client"),
    ("insomnia/", "Insomnia", "http_client"),
    ("httpie/", "HTTPie", "http_client"),
    ("okhttp/", "OkHttp", "http_client"),
    ("apache-httpclient", "Apache HttpClient", "http_client"),
    ("guzzlehttp", "GuzzleHttp", "http_client"),
    ("libwww-perl", "libwww-perl", "http_client"),
    ("java/", "Java HTTP Client", "http_client"),
    ("zgrab", "ZGrab Scanner", "http_client"),
    ("masscan", "Masscan", "http_client"),
    ("nuclei", "Nuclei Scanner", "http_client"),
    ("sqlmap", "sqlmap", "http_client"),
    ("nikto", "Nikto", "http_client"),
    ("nmap scripting", "Nmap", "http_client"),
];

const GENERIC_BOT_TOKENS: &[&str] = &[
    "bot",
    "crawler",
    "spider",
    "scraper",
    "slurp",
    "fetcher",
    "indexer",
    "archiver",
    "monitoring",
    "probe",
    "httpclient",
    "http_client",
    "urlgrabber",
];

/// Classifies an incoming visitor into human vs. bot along with bot family or device/browser/OS.
pub fn classify_visitor(
    raw_ua: Option<&str>,
    is_webdriver: bool,
    suspected_bot: bool,
    viewport_width: Option<u32>,
) -> VisitorClassification {
    let ua = raw_ua.map(str::trim).unwrap_or("");
    let ua_lower = ua.to_ascii_lowercase();

    // 1. Missing or sentinel empty User-Agent.
    if ua.is_empty() || ua_lower == "unknown-bot/empty-ua" {
        return bot_classification("Brak User-Agent", "other_bot");
    }

    // 2. Exact/known bot signature table.
    for &(needle, display_name, category) in BOT_SIGNATURES {
        if ua_lower.contains(needle) {
            return bot_classification(display_name, category);
        }
    }

    // 3. Explicit client-side WebDriver signal (`navigator.webdriver === true`).
    if is_webdriver {
        return bot_classification("Automated Browser (WebDriver)", "automation");
    }

    // 4. Bare Node/Ruby/PHP/Python HTTP client prefixes.
    if ua_lower == "node"
        || ua_lower.starts_with("python/")
        || ua_lower.starts_with("ruby")
        || ua_lower.starts_with("php/")
        || ua_lower.starts_with("curl")
        || ua_lower.starts_with("wget")
    {
        return bot_classification("HTTP Script", "http_client");
    }

    // 5. Generic bot/crawler keyword heuristics.
    if has_generic_bot_token(&ua_lower) {
        return bot_classification("Inny bot / crawler", "other_bot");
    }

    // 6. Server-side stealth scraper heuristic (e.g. spoofed Mozilla UA with no Accept-Language & Accept: */*).
    if suspected_bot {
        return bot_classification("Podejrzany skrypt HTTP", "http_client");
    }

    // Human browser classification.
    let device_type = classify_device(&ua_lower, viewport_width);
    let browser_family = classify_browser(&ua_lower);
    let os_family = classify_os(&ua_lower);

    VisitorClassification {
        is_bot: false,
        bot_name: None,
        bot_category: None,
        device_type,
        browser_family,
        os_family,
    }
}

fn bot_classification(name: &str, category: &'static str) -> VisitorClassification {
    VisitorClassification {
        is_bot: true,
        bot_name: Some(name.to_string()),
        bot_category: Some(category),
        device_type: "bot",
        browser_family: "Bot",
        os_family: "Bot",
    }
}

fn has_generic_bot_token(ua_lower: &str) -> bool {
    // Avoid false positives on known mobile device brands (e.g. Cubot).
    let cleaned = ua_lower.replace("cubot", "");
    let bytes = cleaned.as_bytes();
    GENERIC_BOT_TOKENS.iter().any(|token| {
        cleaned.match_indices(token).any(|(idx, matched)| {
            let end = idx + matched.len();
            let prev_is_alpha = idx > 0 && bytes[idx - 1].is_ascii_alphabetic();
            let next_is_alpha = end < bytes.len() && bytes[end].is_ascii_alphabetic();
            if *token == "bot" || *token == "crawler" || *token == "spider" {
                !next_is_alpha
            } else {
                !prev_is_alpha && !next_is_alpha
            }
        })
    })
}

fn classify_device(ua_lower: &str, viewport_width: Option<u32>) -> &'static str {
    if ua_lower.contains("ipad")
        || ua_lower.contains("tablet")
        || ua_lower.contains("playbook")
        || ua_lower.contains("silk/")
        || (ua_lower.contains("android") && !ua_lower.contains("mobile"))
    {
        return "tablet";
    }
    if ua_lower.contains("mobi")
        || ua_lower.contains("iphone")
        || ua_lower.contains("ipod")
        || ua_lower.contains("android")
        || ua_lower.contains("windows phone")
        || ua_lower.contains("blackberry")
    {
        return "mobile";
    }
    if ua_lower.contains("windows nt")
        || ua_lower.contains("macintosh")
        || ua_lower.contains("mac os x")
        || ua_lower.contains("x11")
        || ua_lower.contains("linux")
        || ua_lower.contains("cros")
    {
        return "desktop";
    }
    if let Some(w) = viewport_width {
        if w > 0 && w < 768 {
            return "mobile";
        }
        if w < 1024 {
            return "tablet";
        }
        return "desktop";
    }
    "unknown"
}

fn classify_browser(ua_lower: &str) -> &'static str {
    if ua_lower.contains("edg/") || ua_lower.contains("edge/") || ua_lower.contains("edgios/") {
        return "Edge";
    }
    if ua_lower.contains("opr/") || ua_lower.contains("opera") {
        return "Opera";
    }
    if ua_lower.contains("samsungbrowser/") {
        return "Samsung Internet";
    }
    if ua_lower.contains("firefox/") || ua_lower.contains("fxios/") {
        return "Firefox";
    }
    if ua_lower.contains("chrome/") || ua_lower.contains("crios/") || ua_lower.contains("chromium/") {
        return "Chrome";
    }
    if ua_lower.contains("safari/") {
        return "Safari";
    }
    "Other"
}

fn classify_os(ua_lower: &str) -> &'static str {
    if ua_lower.contains("iphone") || ua_lower.contains("ipad") || ua_lower.contains("ipod") {
        return "iOS";
    }
    if ua_lower.contains("android") {
        return "Android";
    }
    if ua_lower.contains("windows") {
        return "Windows";
    }
    if ua_lower.contains("cros") {
        return "ChromeOS";
    }
    if ua_lower.contains("mac os x") || ua_lower.contains("macintosh") {
        return "macOS";
    }
    if ua_lower.contains("linux") {
        return "Linux";
    }
    "Other"
}

/// Normalizes a tracked site pathname and filters out internal/admin/asset paths.
pub fn normalize_tracked_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || !trimmed.starts_with('/') {
        return None;
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return None;
    }

    let without_query = trimmed.split(['?', '#']).next().unwrap_or("");
    if without_query.is_empty() || !without_query.starts_with('/') {
        return None;
    }

    // Collapse repeated slashes (`//` -> `/`).
    let mut collapsed = String::with_capacity(without_query.len().min(MAX_PATH_LEN));
    let mut prev_slash = false;
    for ch in without_query.chars() {
        if ch == '/' {
            if !prev_slash {
                collapsed.push('/');
            }
            prev_slash = true;
        } else {
            collapsed.push(ch);
            prev_slash = false;
        }
        if collapsed.chars().count() >= MAX_PATH_LEN {
            break;
        }
    }

    if collapsed.len() > 1 && collapsed.ends_with('/') {
        collapsed.pop();
    }

    let lower = collapsed.to_ascii_lowercase();
    for prefix in EXCLUDED_PATH_PREFIXES {
        if lower == *prefix || lower.starts_with(&format!("{prefix}/")) {
            return None;
        }
    }
    if EXCLUDED_EXACT_PATHS.iter().any(|p| lower == *p) {
        return None;
    }
    if EXCLUDED_ASSET_EXTENSIONS
        .iter()
        .any(|ext| lower.ends_with(ext))
    {
        return None;
    }

    Some(collapsed)
}

/// Extracts only the lowercase external hostname from a referrer URL (drops internal/same-site referrers).
pub fn extract_external_referrer_host(
    raw_referrer: Option<&str>,
    own_hosts: &[String],
) -> Option<String> {
    let raw = raw_referrer?.trim();
    if raw.is_empty() || raw.chars().any(|c| c.is_control()) {
        return None;
    }

    let (_, rest) = raw.split_once("://")?;
    let scheme = raw.split_once("://")?.0.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return None;
    }

    let authority = rest.split(['/', '?', '#']).next()?.trim();
    if authority.is_empty() {
        return None;
    }

    // Strip optional userinfo and port.
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host_only = if host_port.starts_with('[') {
        host_port.split(']').next()?.trim_start_matches('[')
    } else {
        host_port.split(':').next()?
    };

    let normalized = host_only
        .trim()
        .trim_end_matches('.')
        .to_ascii_lowercase();
    let clean = normalized.strip_prefix("www.").unwrap_or(&normalized);

    if clean.is_empty()
        || clean.len() > MAX_REFERRER_HOST_LEN
        || !clean
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    {
        return None;
    }

    if matches!(clean, "localhost" | "127.0.0.1" | "::1" | "0.0.0.0") {
        return None;
    }

    for own in own_hosts {
        let own_clean = own
            .trim()
            .to_ascii_lowercase()
            .split(':')
            .next()
            .unwrap_or("")
            .trim_start_matches("www.")
            .to_string();
        if !own_clean.is_empty() && clean == own_clean {
            return None;
        }
    }

    Some(clean.to_string())
}

/// Validates an optional client-generated non-PII visitor token (`[a-zA-Z0-9_-]{8,64}`).
pub fn sanitize_visitor_id(raw: Option<&str>) -> Option<&str> {
    let val = raw?.trim();
    if !(8..=64).contains(&val.len()) {
        return None;
    }
    if val
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        Some(val)
    } else {
        None
    }
}

/// Sanitizes and truncates a User-Agent header for admin inspection.
pub fn sanitize_user_agent_short(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("unknown-bot/empty-ua") {
        return None;
    }
    let clean: String = trimmed
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_UA_SHORT_LEN)
        .collect();
    if clean.is_empty() {
        None
    } else {
        Some(clean)
    }
}

/// Computes a privacy-preserving, monthly-rotating 32-hex-char SHA-256 visitor hash.
/// Never persists raw IP addresses.
pub fn compute_visitor_hash(
    client_ip: &str,
    visitor_id: Option<&str>,
    raw_ua: Option<&str>,
    is_bot: bool,
    bot_name: Option<&str>,
) -> String {
    let month_salt = Utc::now().format("%Y-%m").to_string();
    let mut hasher = Sha256::new();
    hasher.update(b"kursingo-traffic-v1|");
    hasher.update(month_salt.as_bytes());
    hasher.update(b"|");
    hasher.update(client_ip.as_bytes());
    hasher.update(b"|");

    if is_bot {
        hasher.update(b"bot|");
        if let Some(name) = bot_name {
            hasher.update(name.as_bytes());
        } else if let Some(ua) = raw_ua {
            hasher.update(ua.as_bytes());
        }
    } else if let Some(vid) = visitor_id {
        hasher.update(b"vid|");
        hasher.update(vid.as_bytes());
    } else {
        hasher.update(b"ua|");
        hasher.update(raw_ua.unwrap_or("").as_bytes());
    }

    let digest = hasher.finalize();
    let mut hex = String::with_capacity(32);
    for byte in &digest[..16] {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_known_bots_and_crawlers() {
        let g = classify_visitor(
            Some("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"),
            false,
            false,
            None,
        );
        assert!(g.is_bot);
        assert_eq!(g.bot_name.as_deref(), Some("Googlebot"));
        assert_eq!(g.bot_category, Some("search_engine"));

        let ai = classify_visitor(
            Some("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2"),
            false,
            false,
            None,
        );
        assert!(ai.is_bot);
        assert_eq!(ai.bot_name.as_deref(), Some("GPTBot"));
        assert_eq!(ai.bot_category, Some("ai_crawler"));

        let curl = classify_visitor(Some("curl/8.7.1"), false, false, None);
        assert!(curl.is_bot);
        assert_eq!(curl.bot_name.as_deref(), Some("curl"));
        assert_eq!(curl.bot_category, Some("http_client"));

        let wd = classify_visitor(
            Some("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"),
            true,
            false,
            Some(1280),
        );
        assert!(wd.is_bot);
        assert_eq!(wd.bot_category, Some("automation"));

        let empty = classify_visitor(None, false, false, None);
        assert!(empty.is_bot);
        assert_eq!(empty.bot_category, Some("other_bot"));
    }

    #[test]
    fn classifies_human_devices_browsers_and_os() {
        let chrome_win = classify_visitor(
            Some("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"),
            false,
            false,
            Some(1440),
        );
        assert!(!chrome_win.is_bot);
        assert_eq!(chrome_win.device_type, "desktop");
        assert_eq!(chrome_win.browser_family, "Chrome");
        assert_eq!(chrome_win.os_family, "Windows");

        let safari_ios = classify_visitor(
            Some("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"),
            false,
            false,
            Some(390),
        );
        assert!(!safari_ios.is_bot);
        assert_eq!(safari_ios.device_type, "mobile");
        assert_eq!(safari_ios.browser_family, "Safari");
        assert_eq!(safari_ios.os_family, "iOS");

        let ipad = classify_visitor(
            Some("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"),
            false,
            false,
            Some(820),
        );
        assert!(!ipad.is_bot);
        assert_eq!(ipad.device_type, "tablet");
        assert_eq!(ipad.os_family, "iOS");

        let edge = classify_visitor(
            Some("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"),
            false,
            false,
            Some(1920),
        );
        assert!(!edge.is_bot);
        assert_eq!(edge.browser_family, "Edge");
    }

    #[test]
    fn normalizes_paths_and_excludes_internal_routes() {
        assert_eq!(normalize_tracked_path("/"), Some("/".to_string()));
        assert_eq!(
            normalize_tracked_path("/szukaj/?city=Warszawa#top"),
            Some("/szukaj".to_string())
        );
        assert_eq!(
            normalize_tracked_path("//zajecia//joga-dla-poczatkujacych/"),
            Some("/zajecia/joga-dla-poczatkujacych".to_string())
        );
        assert_eq!(
            normalize_tracked_path("/robots.txt"),
            Some("/robots.txt".to_string())
        );
        assert_eq!(
            normalize_tracked_path("/sitemap.xml"),
            Some("/sitemap.xml".to_string())
        );
        assert_eq!(normalize_tracked_path("/admin"), None);
        assert_eq!(normalize_tracked_path("/admin/ruch"), None);
        assert_eq!(normalize_tracked_path("/api/v1/activities"), None);
        assert_eq!(normalize_tracked_path("/_next/static/chunk.js"), None);
        assert_eq!(normalize_tracked_path("/images/cover.jpg"), None);
        assert_eq!(normalize_tracked_path("relative/path"), None);
    }

    #[test]
    fn extracts_external_referrer_hosts_only() {
        let own = vec!["kursingo.pl".to_string(), "www.kursingo.pl".to_string()];
        assert_eq!(
            extract_external_referrer_host(Some("https://www.google.com/search?q=joga"), &own),
            Some("google.com".to_string())
        );
        assert_eq!(
            extract_external_referrer_host(Some("https://kursingo.pl/szukaj"), &own),
            None
        );
        assert_eq!(
            extract_external_referrer_host(Some("http://127.0.0.1:3000/"), &own),
            None
        );
        assert_eq!(
            extract_external_referrer_host(Some("javascript:alert(1)"), &own),
            None
        );
    }
}
