export interface ApiErrorBody {
  code: string;
  message: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  environment: string;
}

export interface ReadinessResponse {
  status: string;
  database: string;
}

export type AccountRole = 'customer' | 'organizer' | 'admin';
export type AccountMode = 'customer' | 'organizer';

export interface SwitchModeRequest {
  mode: AccountMode;
}

export interface RegisterRequest {
  email: string;
  password: string;
  display_name: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthUserResponse {
  id: string;
  email: string;
  display_name: string;
  preferred_locale: string;
  roles: AccountRole[];
  avatar_url: string | null;
}

export interface SessionStatusResponse {
  user: AuthUserResponse | null;
}

export type DeliveryModeDto = 'in_person' | 'online' | 'hybrid';
export type PriceUnitDto = 'session' | 'course' | 'month' | 'workshop';
export type ActivitySort = 'featured' | 'newest' | 'price_asc' | 'price_desc';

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
  delivery_mode: DeliveryModeDto;
  currency: string;
  price_minor: number;
  price_unit: PriceUnitDto;
  min_age_years: number | null;
  max_age_years: number | null;
  city: string | null;
  district: string | null;
  cover_image_url: string | null;
  is_featured: boolean;
  next_schedule_label: string | null;
  active_group_count: number;
  total_capacity: number;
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
  currency: string;
  price_minor: number;
  price_unit: PriceUnitDto;
  min_age_years: number | null;
  max_age_years: number | null;
  country_code: string;
  city: string | null;
  district: string | null;
  address_line: string | null;
  timezone: string;
  cover_image_url: string | null;
  is_featured: boolean;
  groups: ActivityGroupDto[];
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

export interface CreateBookingRequest {
  session_id: string;
  participant_id: string;
}

export interface BookingSummary {
  id: string;
  activity_slug: string;
  activity_title: string;
  organizer_name: string;
  group_name: string;
  participant_id: string;
  participant_name: string;
  chat_thread_id: string | null;
  group_chat_thread_id?: string | null;
  session_starts_at: string;
  session_ends_at: string;
  status: BookingStatus;
  price_minor: number;
  currency: string;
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
}

export interface SendChatMessageRequest {
  body: string;
}

export interface ChatUnreadResponse {
  unread_total: number;
}

export type ActivityStatusDto = 'draft' | 'published' | 'archived';

export interface OrganizerProfileDto {
  slug: string;
  display_name: string;
  bio: string | null;
  website_url: string | null;
  city: string | null;
  verified: boolean;
  default_currency: string;
  commission_bps: number;
}

export interface UploadedImageResponse {
  url: string;
}

export interface OrganizerProfileUpdate {
  display_name: string;
  bio?: string | null;
  website_url?: string | null;
  city?: string | null;
}

export interface GroupUpsertRequest {
  name: string;
  schedule_label?: string | null;
  capacity: number;
  starts_on?: string | null;
  ends_on?: string | null;
  is_active: boolean;
}

export interface ActivityUpsertRequest {
  slug?: string | null;
  title: string;
  summary: string;
  description: string;
  category_slug: string;
  delivery_mode: DeliveryModeDto;
  price_minor: number;
  price_unit: PriceUnitDto;
  min_age_years?: number | null;
  max_age_years?: number | null;
  city?: string | null;
  district?: string | null;
  address_line?: string | null;
  cover_image_url?: string | null;
  status: ActivityStatusDto;
  initial_groups: GroupUpsertRequest[];
}

export interface OrganizerActivitySummary {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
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
  district: string | null;
  address_line: string | null;
  cover_image_url: string | null;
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
  price_minor: number;
  currency: string;
  created_at: string;
}

export interface OrganizerRosterResponse {
  activity_id: string;
  activity_title: string;
  items: OrganizerRosterEntry[];
}
