import {
  deleteJsonWithBody,
  encodeQuery,
  getJson,
  postJson,
  putJson,
} from './api';
import type {
  AccountRole,
  ActivityStatusDto,
  AdminActivityDetailResponse,
  AdminActivityRow,
  AdminAuditLogRow,
  AdminCategoryRow,
  AdminCategoryUpsertRequest,
  AdminOrderDetailResponse,
  AdminOrderRow,
  AdminOrganizerDetailResponse,
  AdminOrganizerRow,
  AdminOverviewResponse,
  AdminPageResponse,
  AdminReviewKind,
  AdminReviewRow,
  AdminTrafficRange,
  AdminTrafficResponse,
  AdminUserDetailResponse,
  AdminUserRow,
  ModerationReportDetailResponse,
  ModerationReportDto,
  ModerationResolutionAction,
  OrganizerVerificationStatus,
} from './types';

function withQuery(path: string, params: Record<string, string | number | undefined>): string {
  const pairs: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && String(v).trim() !== '') {
      pairs.push([k, String(v).trim()]);
    }
  }
  return pairs.length > 0 ? `${path}?${encodeQuery(pairs)}` : path;
}

export function getAdminOverview(range: '7d' | '30d' = '7d', signal?: AbortSignal) {
  return getJson<AdminOverviewResponse>(
    withQuery('/api/v1/admin/overview', { range }),
    { signal },
  );
}

export function getAdminTraffic(
  range: AdminTrafficRange = '24h',
  signal?: AbortSignal,
) {
  return getJson<AdminTrafficResponse>(
    withQuery('/api/v1/admin/traffic', { range }),
    { signal },
  );
}

// Reports
export function listAdminReports(
  params: { status?: string; target_type?: string; q?: string; page?: number; page_size?: number },
  signal?: AbortSignal,
) {
  return getJson<AdminPageResponse<ModerationReportDto>>(
    withQuery('/api/v1/admin/reports', params),
    { signal },
  );
}

export function getAdminReportDetail(id: string, signal?: AbortSignal) {
  return getJson<ModerationReportDetailResponse>(
    `/api/v1/admin/reports/${encodeURIComponent(id)}`,
    { signal },
  );
}

export function assignAdminReport(id: string, assignToSelf: boolean) {
  return putJson(`/api/v1/admin/reports/${encodeURIComponent(id)}/assign`, {
    assign_to_self: assignToSelf,
  });
}

export function resolveAdminReport(
  id: string,
  payload: {
    status: 'resolved' | 'dismissed';
    resolution_note?: string | null;
    action: ModerationResolutionAction;
  },
) {
  return postJson(`/api/v1/admin/reports/${encodeURIComponent(id)}/resolve`, payload);
}

// Users
export function listAdminUsers(
  params: { q?: string; role?: string; active?: string; page?: number; page_size?: number },
  signal?: AbortSignal,
) {
  return getJson<AdminPageResponse<AdminUserRow>>(
    withQuery('/api/v1/admin/users', params),
    { signal },
  );
}

export function getAdminUserDetail(id: string, signal?: AbortSignal) {
  return getJson<AdminUserDetailResponse>(
    `/api/v1/admin/users/${encodeURIComponent(id)}`,
    { signal },
  );
}

export function setAdminUserActive(
  id: string,
  payload: { value: boolean; reason: string; current_password?: string },
) {
  return putJson(`/api/v1/admin/users/${encodeURIComponent(id)}/active`, payload);
}

export function setAdminUserRoles(
  id: string,
  payload: { roles: AccountRole[]; reason: string; current_password: string },
) {
  return putJson(`/api/v1/admin/users/${encodeURIComponent(id)}/roles`, payload);
}

export function revokeAdminUserSessions(
  id: string,
  payload: { reason: string; current_password: string },
) {
  return postJson(`/api/v1/admin/users/${encodeURIComponent(id)}/sessions/revoke`, payload);
}

// Organizers
export function listAdminOrganizers(
  params: { verification_status?: string; q?: string; page?: number; page_size?: number },
  signal?: AbortSignal,
) {
  return getJson<AdminPageResponse<AdminOrganizerRow>>(
    withQuery('/api/v1/admin/organizers', params),
    { signal },
  );
}

export function getAdminOrganizerDetail(id: string, signal?: AbortSignal) {
  return getJson<AdminOrganizerDetailResponse>(
    `/api/v1/admin/organizers/${encodeURIComponent(id)}`,
    { signal },
  );
}

export function setAdminOrganizerVerification(
  id: string,
  payload: { status: OrganizerVerificationStatus; note?: string | null },
) {
  return putJson(
    `/api/v1/admin/organizers/${encodeURIComponent(id)}/verification`,
    payload,
  );
}

// Activities
export function listAdminActivities(
  params: {
    status?: string;
    category?: string;
    featured?: string;
    reported?: string;
    q?: string;
    page?: number;
    page_size?: number;
  },
  signal?: AbortSignal,
) {
  return getJson<AdminPageResponse<AdminActivityRow>>(
    withQuery('/api/v1/admin/activities', params),
    { signal },
  );
}

export function getAdminActivityDetail(id: string, signal?: AbortSignal) {
  return getJson<AdminActivityDetailResponse>(
    `/api/v1/admin/activities/${encodeURIComponent(id)}`,
    { signal },
  );
}

export function setAdminActivityStatus(
  id: string,
  payload: { status: ActivityStatusDto; reason: string },
) {
  return putJson(`/api/v1/admin/activities/${encodeURIComponent(id)}/status`, payload);
}

export function setAdminActivityFeatured(
  id: string,
  payload: { value: boolean; reason?: string | null },
) {
  return putJson(`/api/v1/admin/activities/${encodeURIComponent(id)}/featured`, payload);
}

// Orders (read-only)
export function listAdminOrders(
  params: {
    status?: string;
    method?: string;
    provider?: string;
    q?: string;
    page?: number;
    page_size?: number;
  },
  signal?: AbortSignal,
) {
  return getJson<AdminPageResponse<AdminOrderRow>>(
    withQuery('/api/v1/admin/orders', params),
    { signal },
  );
}

export function getAdminOrderDetail(id: string, signal?: AbortSignal) {
  return getJson<AdminOrderDetailResponse>(
    `/api/v1/admin/orders/${encodeURIComponent(id)}`,
    { signal },
  );
}

// Reviews
export function listAdminReviews(
  params: { kind: AdminReviewKind; rating?: string; q?: string; page?: number; page_size?: number },
  signal?: AbortSignal,
) {
  return getJson<AdminPageResponse<AdminReviewRow>>(
    withQuery('/api/v1/admin/reviews', params),
    { signal },
  );
}

export function deleteAdminReview(kind: AdminReviewKind, id: string, reason: string) {
  return deleteJsonWithBody(
    `/api/v1/admin/reviews/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`,
    { reason },
  );
}

// Categories
export function listAdminCategories(signal?: AbortSignal) {
  return getJson<AdminCategoryRow[]>('/api/v1/admin/categories', { signal });
}

export function createAdminCategory(payload: AdminCategoryUpsertRequest) {
  return postJson<AdminCategoryUpsertRequest, AdminCategoryRow[]>(
    '/api/v1/admin/categories',
    payload,
  );
}

export function updateAdminCategory(id: string, payload: AdminCategoryUpsertRequest) {
  return putJson<AdminCategoryUpsertRequest, AdminCategoryRow[]>(
    `/api/v1/admin/categories/${encodeURIComponent(id)}`,
    payload,
  );
}

export function deleteAdminCategory(
  id: string,
  payload: {
    reason: string;
    reassign_to_category_id?: string | null;
    current_password: string;
  },
) {
  return deleteJsonWithBody<typeof payload, AdminCategoryRow[]>(
    `/api/v1/admin/categories/${encodeURIComponent(id)}`,
    payload,
  );
}

// Audit log (read-only)
export function listAdminAudit(
  params: {
    actor?: string;
    action?: string;
    target_type?: string;
    q?: string;
    page?: number;
    page_size?: number;
  },
  signal?: AbortSignal,
) {
  return getJson<AdminPageResponse<AdminAuditLogRow>>(
    withQuery('/api/v1/admin/audit', params),
    { signal },
  );
}
