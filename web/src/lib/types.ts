export interface ApiErrorBody {
  code: string;
  message: string;
}

export type AccountRole = 'customer' | 'organizer' | 'admin';
export type AccountMode = 'customer' | 'organizer';

export interface SwitchModeRequest {
  mode: AccountMode;
}

export interface RegisterRequest {
  email: string;
  password: string;
  display_name?: string;
  first_name?: string | null;
  last_name?: string | null;
  date_of_birth?: string | null;
  phone?: string | null;
  city?: string | null;
  preferred_locale?: string | null;
  account_mode?: AccountMode | null;
  organization_name?: string | null;
  accepted_terms?: boolean;
  marketing_consent?: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthUserResponse {
  id: string;
  email: string;
  display_name: string;
  first_name?: string | null;
  last_name?: string | null;
  date_of_birth?: string | null;
  phone?: string | null;
  city?: string | null;
  marketing_consent?: boolean;
  preferred_locale: string;
  roles: AccountRole[];
  avatar_url: string | null;
}

export interface SessionStatusResponse {
  user: AuthUserResponse | null;
}

export type DeliveryModeDto = 'in_person' | 'online' | 'hybrid';
export type PriceUnitDto = 'session' | 'week' | 'month' | 'year' | 'course' | 'workshop';

export interface CitySuggestion {
  name: string;
  voivodeship: string | null;
  latitude: number | null;
  longitude: number | null;
  activity_count: number;
}

export interface CategorySummary {
  slug: string;
  icon_key: string;
  name: string;
  description: string | null;
  activity_count: number;
}

export interface OrganizerSummary {
  user_id?: string | null;
  slug: string;
  display_name: string;
  bio: string | null;
  website_url: string | null;
  city: string | null;
  verified: boolean;
  average_rating?: number | null;
  reviews_count?: number;
}

export interface ActivitySummary {
  id: string;
  slug: string;
  title: string;
  summary: string;
  category_slug: string;
  category_name: string;
  organizer_slug: string;
  organizer_name: string;
  organizer_verified: boolean;
  organizer_average_rating?: number | null;
  organizer_reviews_count?: number;
  delivery_mode: DeliveryModeDto;
  currency: string;
  price_minor: number;
  price_unit: PriceUnitDto;
  min_age_years: number | null;
  max_age_years: number | null;
  city: string | null;
  cover_image_url: string | null;
  is_featured: boolean;
  next_schedule_label: string | null;
  active_group_count: number;
  total_capacity: number;
  average_rating?: number | null;
  reviews_count?: number;
  distance_km?: number | null;
}

export interface ActivitySessionDto {
  id: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  booked_count: number;
  seats_left: number;
  status: string;
}

export interface ActivityGroupDto {
  id: string;
  name: string;
  schedule_label: string | null;
  capacity: number;
  starts_on: string | null;
  ends_on: string | null;
  upcoming_sessions: ActivitySessionDto[];
}

export interface ActivityDetail {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  category_slug: string;
  category_name: string;
  organizer: OrganizerSummary;
  delivery_mode: DeliveryModeDto;
  locale: string;
  available_locales?: string[];
  currency: string;
  price_minor: number;
  price_unit: PriceUnitDto;
  min_age_years: number | null;
  max_age_years: number | null;
  country_code: string;
  city: string | null;
  address_line: string | null;
  timezone: string;
  cover_image_url: string | null;
  gallery_images?: string[];
  is_featured: boolean;
  average_rating?: number | null;
  reviews_count?: number;
  groups: ActivityGroupDto[];
}

export interface PublicOrganizerSession {
  activity_slug: string;
  activity_title: string;
  cover_image_url: string | null;
  group_name: string;
  starts_at: string;
  ends_at: string;
  spots_left: number;
}

export interface PublicOrganizerReview {
  id: string;
  author_name: string;
  author_avatar_url: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
  activity_slug: string;
  activity_title: string;
}

export interface PublicOrganizerProfile {
  slug: string;
  display_name: string;
  tagline?: string | null;
  bio: string | null;
  website_url: string | null;
  city: string | null;
  banner_image_url?: string | null;
  phone?: string | null;
  contact_email?: string | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
  verified: boolean;
  avatar_url: string | null;
  average_rating: number | null;
  reviews_count: number;
  activities: ActivitySummary[];
  user_id?: string | null;
  member_since?: string | null;
  participants_count?: number;
  upcoming_sessions?: PublicOrganizerSession[];
  recent_reviews?: PublicOrganizerReview[];
}

export interface ActivityReviewDto {
  id: string;
  activity_id: string;
  user_id: string;
  author_name: string;
  author_avatar_url: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
  updated_at: string;
  is_own: boolean;
  verified_attendance?: boolean;
  organizer_reply?: string | null;
  organizer_replied_at?: string | null;
}

export interface ActivityReviewsResponse {
  average_rating: number | null;
  reviews_count: number;
  can_review: boolean;
  can_reply_as_organizer?: boolean;
  items: ActivityReviewDto[];
}

export interface OrganizerReviewDto {
  id: string;
  organizer_id: string;
  user_id: string;
  author_name: string;
  author_avatar_url: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
  updated_at: string;
  is_own: boolean;
  verified_attendance?: boolean;
  organizer_reply?: string | null;
  organizer_replied_at?: string | null;
}

export interface OrganizerReviewsResponse {
  average_rating: number | null;
  reviews_count: number;
  can_review: boolean;
  can_reply_as_organizer?: boolean;
  items: OrganizerReviewDto[];
}

export interface ReplyReviewRequest {
  reply: string | null;
}

export interface UpdateAccountProfileRequest {
  display_name: string;
  first_name?: string | null;
  last_name?: string | null;
  date_of_birth?: string | null;
  phone?: string | null;
  city?: string | null;
  marketing_consent?: boolean | null;
  preferred_locale?: string | null;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

export interface DeleteAccountRequest {
  current_password: string;
}

export interface UpsertReviewRequest {
  rating: number;
  comment?: string | null;
}

export interface FavoriteListResponse {
  items: ActivitySummary[];
}

export interface FavoriteIdsResponse {
  activity_ids: string[];
}

export interface WaitlistJoinRequest {
  session_id: string;
  participant_id: string;
}

export interface WaitlistEntryDto {
  id: string;
  activity_id: string;
  activity_slug: string;
  activity_title: string;
  organizer_name: string;
  group_name: string;
  session_id: string;
  session_starts_at: string;
  session_ends_at: string;
  participant_id: string;
  participant_name: string;
  seats_left: number;
  created_at: string;
  notified_at?: string | null;
  queue_position?: number;
}

export interface WaitlistListResponse {
  items: WaitlistEntryDto[];
}

export interface ActivityListResponse {
  items: ActivitySummary[];
  total: number;
  page: number;
  per_page: number;
  total_pages: number;
  available_cities: string[];
}

export interface ParticipantDto {
  id: string;
  first_name: string;
  last_name: string | null;
  birth_year: number | null;
  is_self: boolean;
  notes: string | null;
}

export interface ParticipantListResponse {
  items: ParticipantDto[];
}

export interface ParticipantInput {
  first_name: string;
  last_name?: string | null;
  birth_year?: number | null;
  notes?: string | null;
}

export type BookingStatus = 'confirmed' | 'cancelled' | 'attended' | 'no_show';
export type PaymentMethod = 'blik' | 'card' | 'transfer' | 'on_site' | 'free';
export type PaymentStatus = 'pending' | 'paid' | 'pay_on_site' | 'refunded' | 'failed';

export interface CreateBookingRequest {
  session_id: string;
  participant_id: string;
  payment_method?: PaymentMethod | null;
}

export interface CheckoutItemRequest {
  session_id: string;
  participant_id: string;
}

export interface CheckoutRequest {
  items: CheckoutItemRequest[];
  payment_method: PaymentMethod;
  expected_total_minor?: number;
}

export interface OrderSummary {
  id: string;
  order_number: string;
  total_minor: number;
  currency: string;
  payment_method: PaymentMethod;
  payment_provider: string;
  payment_status: PaymentStatus;
  items_count: number;
  paid_at?: string | null;
  created_at: string;
}

export interface OrderListResponse {
  items: OrderSummary[];
}

export interface CheckoutResponse {
  order: OrderSummary;
  bookings: BookingSummary[];
  redirect_url?: string | null;
}

export interface BookingSummary {
  id: string;
  activity_slug: string;
  activity_title: string;
  organizer_slug?: string;
  organizer_name: string;
  group_id?: string;
  group_name: string;
  session_id?: string;
  participant_id: string;
  participant_name: string;
  chat_thread_id: string | null;
  group_chat_thread_id?: string | null;
  session_starts_at: string;
  session_ends_at: string;
  status: BookingStatus;
  price_minor: number;
  currency: string;
  order_id?: string | null;
  payment_method?: PaymentMethod;
  payment_status?: PaymentStatus;
  cover_image_url: string | null;
  created_at: string;
  cancellable: boolean;
}

export interface BookingListResponse {
  items: BookingSummary[];
}

export type ChatThreadKind = 'activity_general' | 'group' | 'direct';

export interface ChatMemberDto {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  is_organizer: boolean;
}

export interface ChatMessageDto {
  id: string;
  thread_id: string;
  author_user_id: string | null;
  author_name: string;
  author_avatar_url: string | null;
  body: string;
  is_system: boolean;
  created_at: string;
  edited_at?: string | null;
  deleted_at?: string | null;
  attachment_url?: string | null;
  attachment_name?: string | null;
}

export interface ChatThreadSummary {
  id: string;
  kind: ChatThreadKind;
  group_id: string | null;
  group_name: string | null;
  direct_peer_name: string | null;
  direct_peer_avatar_url: string | null;
  activity_slug: string;
  activity_title: string;
  organizer_name: string;
  cover_image_url: string | null;
  member_count: number;
  unread_count: number;
  last_message: ChatMessageDto | null;
  last_message_at: string | null;
  created_at: string;
}

export interface StartDirectChatRequest {
  initial_message?: string | null;
}

export interface ChatThreadListResponse {
  items: ChatThreadSummary[];
  unread_total: number;
}

export interface ChatThreadDetailResponse {
  thread: ChatThreadSummary;
  members: ChatMemberDto[];
}

export interface ChatMessageListResponse {
  items: ChatMessageDto[];
  has_more?: boolean;
  next_cursor?: string | null;
}

export interface SendChatMessageRequest {
  body: string;
  attachment_url?: string | null;
  attachment_name?: string | null;
}

export interface EditChatMessageRequest {
  body: string;
}

export interface ChatStreamEvent {
  kind: string;
  thread_id: string;
  message_id?: string | null;
  message?: ChatMessageDto | null;
}

export interface ChatUnreadResponse {
  unread_total: number;
}

export type ActivityStatusDto = 'draft' | 'published' | 'archived';

export interface OrganizerProfileDto {
  slug: string;
  display_name: string;
  tagline?: string | null;
  bio: string | null;
  website_url: string | null;
  city: string | null;
  banner_image_url?: string | null;
  phone?: string | null;
  contact_email?: string | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
  verified: boolean;
  default_currency: string;
  commission_bps: number;
  member_since?: string | null;
}

export interface UploadedImageResponse {
  url: string;
}

export interface OrganizerProfileUpdate {
  display_name: string;
  slug?: string | null;
  tagline?: string | null;
  bio?: string | null;
  website_url?: string | null;
  city?: string | null;
  banner_image_url?: string | null;
  phone?: string | null;
  contact_email?: string | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
}

export interface GroupUpsertRequest {
  name: string;
  schedule_label?: string | null;
  capacity: number;
  starts_on?: string | null;
  ends_on?: string | null;
  is_active: boolean;
}

export interface ActivityTranslationDto {
  locale: string;
  title: string;
  summary: string;
  description: string;
}

export interface ActivityUpsertRequest {
  slug?: string | null;
  locale?: string;
  title: string;
  summary: string;
  description: string;
  translations?: ActivityTranslationDto[];
  category_slug: string;
  delivery_mode: DeliveryModeDto;
  price_minor: number;
  price_unit: PriceUnitDto;
  min_age_years?: number | null;
  max_age_years?: number | null;
  city?: string | null;
  address_line?: string | null;
  cover_image_url?: string | null;
  gallery_images?: string[];
  status: ActivityStatusDto;
  initial_groups: GroupUpsertRequest[];
}

export interface OrganizerActivitySummary {
  id: string;
  slug: string;
  locale?: string;
  title: string;
  summary: string;
  description: string;
  translations?: ActivityTranslationDto[];
  status: ActivityStatusDto;
  category_slug: string;
  category_name: string;
  delivery_mode: DeliveryModeDto;
  price_unit: PriceUnitDto;
  price_minor: number;
  currency: string;
  min_age_years: number | null;
  max_age_years: number | null;
  city: string | null;
  address_line: string | null;
  cover_image_url: string | null;
  gallery_images?: string[];
  is_featured: boolean;
  groups_count: number;
  upcoming_sessions_count: number;
  bookings_count: number;
  published_at: string | null;
  updated_at: string;
}

export interface OrganizerActivityListResponse {
  items: OrganizerActivitySummary[];
}

export interface OrganizerSessionDto {
  id: string;
  starts_at: string;
  ends_at: string;
  capacity_override: number | null;
  status: string;
  booked_count: number;
}

export interface OrganizerGroupDto {
  id: string;
  name: string;
  schedule_label: string | null;
  capacity: number;
  starts_on: string | null;
  ends_on: string | null;
  is_active: boolean;
  chat_thread_id?: string | null;
  sessions: OrganizerSessionDto[];
}

export interface OrganizerActivityDetail {
  activity: OrganizerActivitySummary;
  general_chat_thread_id?: string | null;
  groups: OrganizerGroupDto[];
}

export interface SessionCreateRequest {
  starts_at: string;
  ends_at: string;
  capacity_override?: number | null;
}

export interface RecurringSessionsRequest {
  start_date: string;
  end_date: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  timezone_offset_minutes: number;
  capacity_override?: number | null;
}

export interface UpdateBookingStatusRequest {
  status: BookingStatus;
}

export interface CreateModerationReportRequest {
  target_type: 'chat_message' | 'activity' | 'user';
  target_id: string;
  reason: string;
}

export interface AdminPageResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export type OrganizerVerificationStatus =
  | 'pending'
  | 'needs_info'
  | 'verified'
  | 'rejected'
  | 'suspended';

export type ModerationResolutionAction =
  | 'none'
  | 'soft_delete_message'
  | 'archive_activity'
  | 'draft_activity'
  | 'suspend_user';

export type AdminReviewKind = 'activity' | 'organizer';

export interface AdminAuditLogRow {
  id: string;
  actor_user_id: string | null;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string | null;
  before_state: unknown;
  after_state: unknown;
  ip_address: string | null;
  created_at: string;
}

export interface ModerationReportDto {
  id: string;
  reporter_name: string;
  reporter_email: string;
  target_type: string;
  target_id: string;
  target_preview: string | null;
  reason: string;
  status: string;
  resolution_note: string | null;
  resolution_action: string | null;
  assigned_to_id: string | null;
  assigned_to_email: string | null;
  resolved_by_email: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface ModerationReportTargetContext {
  target_exists: boolean;
  title: string;
  subtitle: string | null;
  body_excerpt: string | null;
  status: string | null;
  owner_user_id: string | null;
  owner_email: string | null;
  owner_is_active: boolean | null;
  public_href: string | null;
}

export interface ModerationReportDetailResponse {
  report: ModerationReportDto;
  target_context: ModerationReportTargetContext;
  prior_reports_on_target_count: number;
  recent_audit: AdminAuditLogRow[];
}

export interface AdminOverviewResponse {
  range_days: number;
  users_count: number;
  active_users_count: number;
  new_users_in_range: number;
  organizers_count: number;
  verified_organizers_count: number;
  pending_organizers_count: number;
  stale_pending_organizers_count: number;
  published_activities_count: number;
  draft_activities_count: number;
  draft_without_sessions_count: number;
  bookings_count: number;
  new_bookings_in_range: number;
  orders_count: number;
  new_orders_in_range: number;
  gross_revenue_minor_in_range: number;
  failed_or_stale_orders_count: number;
  reviews_count: number;
  open_reports_count: number;
  active_humans_now: number;
  active_bots_now: number;
  unique_human_visitors_in_range: number;
  human_pageviews_in_range: number;
  bot_hits_in_range: number;
  recent_audit: AdminAuditLogRow[];
}

export type AdminTrafficRange = '1h' | '24h' | '7d' | '30d';

export interface TrafficActivePageRow {
  path: string;
  humans_count: number;
  users_count: number;
  guests_count: number;
}

export interface TrafficLiveStats {
  active_humans_now: number;
  active_users_now: number;
  active_guests_now: number;
  active_bots_now: number;
  active_pages: TrafficActivePageRow[];
}

export interface TrafficSummaryStats {
  total_hits: number;
  human_pageviews: number;
  prev_human_pageviews: number;
  unique_human_visitors: number;
  prev_unique_human_visitors: number;
  unique_logged_in_users: number;
  unique_guests: number;
  logged_in_pageviews: number;
  guest_pageviews: number;
  bot_hits: number;
  prev_bot_hits: number;
  unique_bots: number;
  bot_share_percent: number;
  avg_pages_per_human: number;
}

export interface TrafficTimelinePoint {
  bucket_start: string;
  human_pageviews: number;
  unique_humans: number;
  logged_in_pageviews: number;
  guest_pageviews: number;
  bot_hits: number;
}

export interface TrafficTopPageRow {
  path: string;
  human_pageviews: number;
  unique_humans: number;
  logged_in_pageviews: number;
  bot_hits: number;
}

export interface TrafficBotRow {
  bot_name: string;
  bot_category: string;
  hits: number;
  unique_sources: number;
  last_seen_at: string;
}

export interface TrafficBreakdownItem {
  label: string;
  count: number;
  share_percent: number;
}

export interface TrafficRecentEventRow {
  id: number;
  occurred_at: string;
  visitor_kind: 'user' | 'guest' | 'bot' | string;
  user_email: string | null;
  user_display_name: string | null;
  bot_name: string | null;
  bot_category: string | null;
  path: string;
  referrer_host: string | null;
  device_type: string;
  browser_family: string;
  os_family: string;
  source: 'client' | 'server' | string;
  user_agent_short: string | null;
}

export interface AdminTrafficResponse {
  range: AdminTrafficRange | string;
  range_hours: number;
  active_window_minutes: number;
  generated_at: string;
  live: TrafficLiveStats;
  summary: TrafficSummaryStats;
  timeline: TrafficTimelinePoint[];
  top_pages: TrafficTopPageRow[];
  top_bots: TrafficBotRow[];
  bot_categories: TrafficBreakdownItem[];
  top_referrers: TrafficBreakdownItem[];
  devices: TrafficBreakdownItem[];
  browsers: TrafficBreakdownItem[];
  operating_systems: TrafficBreakdownItem[];
  recent_events: TrafficRecentEventRow[];
}

export interface AdminUserRow {
  id: string;
  email: string;
  display_name: string;
  is_active: boolean;
  roles: AccountRole[];
  active_sessions_count: number;
  reports_against_count: number;
  created_at: string;
}

export interface AdminUserSessionDto {
  id: string;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
}

export interface AdminUserDetailResponse {
  user: AdminUserRow;
  preferred_locale: string;
  organizer_id: string | null;
  organizer_slug: string | null;
  active_sessions: AdminUserSessionDto[];
  bookings_count: number;
  orders_count: number;
  reports_filed_count: number;
  recent_audit: AdminAuditLogRow[];
}

export interface AdminOrganizerRow {
  id: string;
  user_id: string;
  slug: string;
  display_name: string;
  email: string;
  city: string | null;
  verified: boolean;
  verification_status: OrganizerVerificationStatus;
  verification_note: string | null;
  activities_count: number;
  published_activities_count: number;
  created_at: string;
}

export interface AdminOrganizerActivitySummary {
  id: string;
  slug: string;
  title: string;
  status: ActivityStatusDto;
  is_featured: boolean;
  bookings_count: number;
  created_at: string;
}

export interface AdminOrganizerDetailResponse {
  organizer: AdminOrganizerRow;
  bio: string | null;
  website_url: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  avatar_url: string | null;
  commission_bps: number;
  reviews_count: number;
  average_rating: number | null;
  activities: AdminOrganizerActivitySummary[];
  recent_audit: AdminAuditLogRow[];
}

export interface AdminActivityRow {
  id: string;
  slug: string;
  title: string;
  organizer_id: string;
  organizer_name: string;
  category_name: string;
  status: ActivityStatusDto;
  is_featured: boolean;
  city: string | null;
  delivery_mode: string;
  price_minor: number;
  currency: string;
  bookings_count: number;
  reviews_count: number;
  open_reports_count: number;
  created_at: string;
}

export interface AdminActivityDetailResponse {
  activity: AdminActivityRow;
  organizer_slug: string;
  summary: string;
  cover_image_url: string | null;
  groups_count: number;
  upcoming_sessions_count: number;
  active_bookings_count: number;
  warnings: string[];
  recent_audit: AdminAuditLogRow[];
}

export interface AdminOrderRow {
  id: string;
  order_number: string;
  user_id: string;
  user_email: string;
  user_name: string;
  total_minor: number;
  currency: string;
  payment_method: string;
  payment_provider: string;
  payment_status: string;
  external_payment_id: string | null;
  bookings_count: number;
  paid_at: string | null;
  created_at: string;
}

export interface AdminOrderBookingItem {
  booking_id: string;
  activity_title: string;
  activity_slug: string;
  group_name: string;
  session_starts_at: string;
  status: string;
  payment_status: string;
  price_minor: number;
  currency: string;
}

export interface AdminOrderDetailResponse {
  order: AdminOrderRow;
  is_sandbox: boolean;
  items: AdminOrderBookingItem[];
}

export interface AdminReviewRow {
  id: string;
  kind: AdminReviewKind;
  author_user_id: string;
  author_name: string;
  author_email: string;
  target_id: string;
  target_slug: string;
  target_title: string;
  rating: number;
  comment: string | null;
  organizer_reply: string | null;
  created_at: string;
}

export interface AdminCategoryRow {
  id: string;
  slug: string;
  icon_key: string;
  sort_order: number;
  is_active: boolean;
  name: string;
  description: string | null;
  name_en: string | null;
  description_en: string | null;
  activity_count: number;
}

export interface AdminCategoryUpsertRequest {
  slug: string;
  icon_key: string;
  sort_order: number;
  is_active: boolean;
  name: string;
  description?: string | null;
  name_en?: string | null;
  description_en?: string | null;
}

export interface OrganizerRosterEntry {
  booking_id: string;
  activity_title: string;
  group_name: string;
  participant_id: string;
  participant_name: string;
  account_email: string;
  session_starts_at: string;
  session_ends_at: string;
  status: string;
  payment_method?: string;
  payment_status?: string;
  price_minor: number;
  currency: string;
  created_at: string;
}

export interface OrganizerRosterResponse {
  activity_id: string;
  activity_title: string;
  items: OrganizerRosterEntry[];
}

export interface OrganizerDashboardSession {
  session_id: string;
  activity_id: string;
  activity_slug: string;
  activity_title: string;
  cover_image_url: string | null;
  group_name: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  booked_count: number;
}

export interface OrganizerDashboardEvent {
  kind: 'booked' | 'cancelled';
  booking_id: string;
  participant_name: string;
  activity_id: string;
  activity_title: string;
  session_starts_at: string;
  occurred_at: string;
}

export interface OrganizerDailyBookings {
  date: string;
  count: number;
}

export interface OrganizerDashboardKpis {
  currency: string;
  revenue_minor: number;
  revenue_30d_minor: number;
  bookings_7d: number;
  bookings_prev_7d: number;
  upcoming_capacity: number;
  upcoming_booked: number;
}

export interface OrganizerDashboardResponse {
  kpis: OrganizerDashboardKpis;
  upcoming_sessions: OrganizerDashboardSession[];
  recent_events: OrganizerDashboardEvent[];
  daily_bookings: OrganizerDailyBookings[];
}
