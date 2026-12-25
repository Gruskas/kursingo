'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Modal } from '@/components/design-system/Modal';
import {
  IconArrowLeft,
  IconArrowRight,
  IconCamera,
  IconEdit,
  IconMessage,
  IconSend,
  IconSparkles,
  IconTrash,
  IconX,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import {
  ApiError,
  deleteJson,
  errorMessage,
  getJson,
  postJson,
  putJson,
  uploadRawImage,
} from '@/lib/api';
import { setChatUnreadTotal, subscribeChatEvents } from '@/lib/chatStream';
import {
  chatThreadKindLabelPl,
  formatDatetimeLocalPl,
  initialOf,
  membersLabel,
  unreadLabel,
} from '@/lib/format';
import { trLocale, type Locale } from '@/lib/i18n';
import type {
  ChatMessageDto,
  ChatMessageListResponse,
  ChatStreamEvent,
  ChatThreadDetailResponse,
  ChatThreadKind,
  ChatThreadListResponse,
  ChatThreadSummary,
  ChatUnreadResponse,
  CreateModerationReportRequest,
  EditChatMessageRequest,
  SendChatMessageRequest,
  StartDirectChatRequest,
  UploadedImageResponse,
} from '@/lib/types';
import { MAX_CHAT_MESSAGE_CHARS, normalizeChatMessage } from '@/lib/validation';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

function threadTimeLabel(thread: ChatThreadSummary, locale: Locale): string {
  return formatDatetimeLocalPl(thread.last_message_at ?? thread.created_at, locale);
}

function threadCover(thread: ChatThreadSummary) {
  if (thread.kind === 'direct') {
    const name = thread.direct_peer_name ?? thread.organizer_name;
    return thread.direct_peer_avatar_url ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={thread.direct_peer_avatar_url}
        alt={name}
        loading="lazy"
        className="h-11 w-11 shrink-0 rounded-full object-cover"
      />
    ) : (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-sm font-bold text-brand-700">
        {initialOf(name)}
      </span>
    );
  }

  return thread.cover_image_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={thread.cover_image_url}
      alt={thread.activity_title}
      loading="lazy"
      className="h-11 w-11 shrink-0 rounded-xl object-cover"
    />
  ) : (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 font-display text-sm font-bold text-brand-700">
      {initialOf(thread.activity_title)}
    </span>
  );
}

function threadDisplayTitle(thread: ChatThreadSummary): string {
  if (thread.kind === 'activity_general') return thread.activity_title;
  if (thread.kind === 'group') return thread.group_name ?? thread.activity_title;
  return thread.direct_peer_name ?? thread.organizer_name;
}

function threadDisplaySubtitle(thread: ChatThreadSummary, locale: Locale): string {
  if (thread.kind === 'activity_general') {
    return `${trLocale(locale, 'Czat ogólny', 'General chat')} · ${thread.organizer_name}`;
  }
  if (thread.kind === 'group') return `${thread.activity_title} · ${thread.organizer_name}`;
  return `${trLocale(locale, 'Wiadomość prywatna', 'Direct message')} · ${thread.activity_title}`;
}

function threadKindBadgeClass(kind: ChatThreadKind): string {
  if (kind === 'group') {
    return 'inline-flex shrink-0 items-center rounded-full border border-brand-200 bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700 dark:border-brand-400/35 dark:bg-brand-500/25 dark:text-brand-800';
  }
  if (kind === 'direct') {
    return 'inline-flex shrink-0 items-center rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-600';
  }
  return 'inline-flex shrink-0 items-center rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-semibold text-ink-secondary';
}

type ThreadFilter = 'all' | 'group' | 'general' | 'direct';

const FILTERS: Array<[ThreadFilter, string, string]> = [
  ['all', 'Wszystkie', 'All'],
  ['group', 'Grupy', 'Groups'],
  ['general', 'Ogólne', 'General'],
  ['direct', 'Prywatne', 'Direct'],
];

function matchesFilter(filter: ThreadFilter, kind: ChatThreadKind): boolean {
  if (filter === 'all') return true;
  if (filter === 'group') return kind === 'group';
  if (filter === 'general') return kind === 'activity_general';
  return kind === 'direct';
}

function MessageRow({
  message,
  ownId,
  canModerate,
  onStartEdit,
  onDelete,
  onReport,
}: {
  message: ChatMessageDto;
  ownId: string | null;
  canModerate: boolean;
  onStartEdit: (message: ChatMessageDto) => void;
  onDelete: (message: ChatMessageDto) => void;
  onReport: (message: ChatMessageDto) => void;
}) {
  const { locale, tr } = useLocale();
  const time = formatDatetimeLocalPl(message.created_at, locale);
  const isDeleted = Boolean(message.deleted_at);

  if (message.is_system || message.author_user_id === null) {
    return (
      <div className="flex justify-center py-1">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-full bg-surface-subtle px-3 py-1 text-center text-[11px] leading-relaxed text-ink-muted">
          {message.body}
        </p>
      </div>
    );
  }

  const isOwn =
    Boolean(ownId) && message.author_user_id === ownId && !message.is_system;

  const actions = !isDeleted ? (
    <div className="mt-1 flex items-center gap-2 text-[10px] text-ink-muted">
      <span>{time}</span>
      {message.edited_at ? <span>{tr('(edytowano)', '(edited)')}</span> : null}
      {isOwn ? (
        <button
          type="button"
          onClick={() => onStartEdit(message)}
          className="inline-flex items-center gap-0.5 hover:text-brand-600 cursor-pointer"
          title={tr('Edytuj wiadomość', 'Edit message')}
        >
          <IconEdit className="h-3 w-3" />
          {tr('Edytuj', 'Edit')}
        </button>
      ) : null}
      {isOwn || canModerate ? (
        <button
          type="button"
          onClick={() => onDelete(message)}
          className="inline-flex items-center gap-0.5 hover:text-danger-600 cursor-pointer"
          title={tr('Usuń wiadomość', 'Delete message')}
        >
          <IconTrash className="h-3 w-3" />
          {tr('Usuń', 'Delete')}
        </button>
      ) : null}
      {!isOwn ? (
        <button
          type="button"
          onClick={() => onReport(message)}
          className="hover:text-danger-600 cursor-pointer"
        >
          {tr('Zgłoś', 'Report')}
        </button>
      ) : null}
    </div>
  ) : (
    <span className="mt-1 text-[10px] text-ink-muted">{time}</span>
  );

  const attachmentEl =
    !isDeleted && message.attachment_url ? (
      <a
        href={message.attachment_url}
        target="_blank"
        rel="noopener noreferrer"
        className="mb-1.5 block overflow-hidden rounded-lg border border-black/10"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={message.attachment_url}
          alt={message.attachment_name ?? tr('Załącznik', 'Attachment')}
          loading="lazy"
          className="max-h-60 w-auto max-w-full object-contain"
        />
      </a>
    ) : null;

  if (isOwn) {
    return (
      <div className="flex flex-col items-end">
        <div
          className={`max-w-[85%] whitespace-pre-wrap break-words rounded-[var(--radius-panel)] rounded-br-md px-3.5 py-2 text-sm leading-relaxed ${
            isDeleted
              ? 'border border-dashed border-line bg-surface-subtle italic text-ink-muted'
              : 'bg-brand-500 text-white'
          }`}
        >
          {attachmentEl}
          {message.body ? <p>{message.body}</p> : null}
        </div>
        {actions}
      </div>
    );
  }

  return (
    <div className="flex items-end gap-2">
      {message.author_avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={message.author_avatar_url}
          alt={message.author_name}
          loading="lazy"
          className="h-7 w-7 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-bold text-brand-700">
          {initialOf(message.author_name)}
        </span>
      )}
      <div className="min-w-0 max-w-[85%]">
        <p className="mb-0.5 text-[11px] font-medium text-ink-secondary">
          {message.author_name}
        </p>
        <div
          className={`whitespace-pre-wrap break-words rounded-[var(--radius-panel)] rounded-bl-md border px-3.5 py-2 text-sm leading-relaxed ${
            isDeleted
              ? 'border-dashed border-line bg-surface-subtle italic text-ink-muted'
              : 'border-line bg-surface text-ink'
          }`}
        >
          {attachmentEl}
          {message.body ? <p>{message.body}</p> : null}
        </div>
        {actions}
      </div>
    </div>
  );
}

function Conversation({
  threadId,
  onRefreshThreads,
  onMarkThreadReadLocally,
  sseSyncTick,
  incomingEvent,
}: {
  threadId: string;
  onRefreshThreads: () => void;
  onMarkThreadReadLocally: (threadId: string) => void;
  sseSyncTick: number;
  incomingEvent: ChatStreamEvent | null;
}) {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const readDebounceRef = useRef<number | null>(null);

  const [detail, setDetail] = useState<ChatThreadDetailResponse | null>(null);
  const [messages, setMessages] = useState<ChatMessageDto[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [dmBusy, setDmBusy] = useState(false);

  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<{ url: string; name: string } | null>(
    null,
  );
  const [uploading, setUploading] = useState(false);
  const [editingMsg, setEditingMsg] = useState<ChatMessageDto | null>(null);
  const [reportTarget, setReportTarget] = useState<ChatMessageDto | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const scheduleMarkRead = useCallback(() => {
    if (readDebounceRef.current !== null) {
      window.clearTimeout(readDebounceRef.current);
    }
    readDebounceRef.current = window.setTimeout(() => {
      readDebounceRef.current = null;
      postJson<undefined, ChatUnreadResponse>(`/api/v1/chat/threads/${threadId}/read`)
        .then((readRes) => {
          setChatUnreadTotal(readRes.unread_total);
          onMarkThreadReadLocally(threadId);
        })
        .catch(() => {
          // ignore transient read receipt failures
        });
    }, 350);
  }, [threadId, onMarkThreadReadLocally]);

  useEffect(() => {
    return () => {
      if (readDebounceRef.current !== null) {
        window.clearTimeout(readDebounceRef.current);
        readDebounceRef.current = null;
      }
    };
  }, [threadId]);

  const loadLatestMessages = useCallback(async () => {
    try {
      const payload = await getJson<ChatMessageListResponse>(
        `/api/v1/chat/threads/${threadId}/messages?limit=50`,
      );
      setMessages((current) => {
        if (!current) {
          setHasMore(Boolean(payload.has_more));
          setNextCursor(payload.next_cursor ?? null);
          return payload.items;
        }
        // Merge updated/new messages while preserving loaded older history
        const byId = new Map<string, ChatMessageDto>();
        for (const msg of current) byId.set(msg.id, msg);
        for (const msg of payload.items) byId.set(msg.id, msg);
        return Array.from(byId.values()).sort((a, b) =>
          a.created_at.localeCompare(b.created_at),
        );
      });
      scheduleMarkRead();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
        setMessages(null);
        setDetail(null);
        setLoadError(
          tr(
            'Nie masz już dostępu do tej rozmowy.',
            'You no longer have access to this conversation.',
          ),
        );
        onRefreshThreads();
      }
    }
  }, [threadId, onRefreshThreads, scheduleMarkRead, tr]);

  useEffect(() => {
    const controller = new AbortController();
    setDetail(null);
    setMessages(null);
    setHasMore(false);
    setNextCursor(null);
    setLoadError(null);
    setSendError(null);
    setEditingMsg(null);
    setAttachment(null);

    Promise.all([
      getJson<ChatThreadDetailResponse>(`/api/v1/chat/threads/${threadId}`, {
        signal: controller.signal,
      }),
      getJson<ChatMessageListResponse>(
        `/api/v1/chat/threads/${threadId}/messages?limit=50`,
        { signal: controller.signal },
      ),
    ])
      .then(([threadDetail, messageList]) => {
        if (controller.signal.aborted) return;
        setDetail(threadDetail);
        setMessages(messageList.items);
        setHasMore(Boolean(messageList.has_more));
        setNextCursor(messageList.next_cursor ?? null);
        postJson<undefined, ChatUnreadResponse>(
          `/api/v1/chat/threads/${threadId}/read`,
        )
          .then((readRes) => {
            setChatUnreadTotal(readRes.unread_total);
            onMarkThreadReadLocally(threadId);
          })
          .catch(() => {
            // ignore transient read receipt failures
          });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        if (!controller.signal.aborted) setLoadError(errorMessage(error));
      });

    return () => {
      controller.abort();
    };
  }, [threadId, reload, onMarkThreadReadLocally]);

  // Apply incremental SSE message DTOs directly into React state without extra HTTP GETs
  useEffect(() => {
    if (!incomingEvent || incomingEvent.thread_id !== threadId) return;
    const msg = incomingEvent.message;
    if (!msg) {
      void loadLatestMessages();
      return;
    }
    setMessages((current) => {
      if (!current) return current;
      const byId = new Map<string, ChatMessageDto>();
      for (const existing of current) byId.set(existing.id, existing);
      byId.set(msg.id, msg);
      return Array.from(byId.values()).sort((a, b) =>
        a.created_at.localeCompare(b.created_at),
      );
    });
    if (
      incomingEvent.kind === 'message_created' &&
      msg.author_user_id !== auth.user?.id
    ) {
      scheduleMarkRead();
    }
  }, [incomingEvent, threadId, auth.user?.id, loadLatestMessages, scheduleMarkRead]);

  // Full sync fallback only when SSE reports lag/resync
  useEffect(() => {
    if (sseSyncTick === 0) return;
    void loadLatestMessages();
  }, [sseSyncTick, loadLatestMessages]);

  const loadOlder = async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const payload = await getJson<ChatMessageListResponse>(
        `/api/v1/chat/threads/${threadId}/messages?before=${encodeURIComponent(nextCursor)}&limit=50`,
      );
      setHasMore(Boolean(payload.has_more));
      setNextCursor(payload.next_cursor ?? null);
      setMessages((current) => {
        const existing = current ?? [];
        const existingIds = new Set(existing.map((m) => m.id));
        const older = payload.items.filter((m) => !existingIds.has(m.id));
        return [...older, ...existing];
      });
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  };

  const uploadAttachment = async (file: File | undefined | null) => {
    if (!file || uploading) return;
    setSendError(null);
    setUploading(true);
    try {
      const uploaded = await uploadRawImage<UploadedImageResponse>(
        '/api/v1/chat/uploads',
        file,
        tr('Nie udało się przesłać obrazu.', 'Failed to upload image.'),
      );
      setAttachment({ url: uploaded.url, name: file.name });
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const send = async () => {
    if (sending || uploading) return;
    setSendError(null);

    if (editingMsg) {
      const validation = normalizeChatMessage(draft);
      if (!validation.ok) return;
      setSending(true);
      try {
        const updated = await putJson<EditChatMessageRequest, ChatMessageDto>(
          `/api/v1/chat/messages/${editingMsg.id}`,
          { body: validation.value },
        );
        setMessages((current) =>
          current
            ? current.map((m) => (m.id === updated.id ? updated : m))
            : current,
        );
        setEditingMsg(null);
        setDraft('');
        onRefreshThreads();
      } catch (error) {
        setSendError(errorMessage(error));
      } finally {
        setSending(false);
      }
      return;
    }

    const trimmed = draft.trim();
    if (!trimmed && !attachment) return;
    if (trimmed) {
      const validation = normalizeChatMessage(draft);
      if (!validation.ok) return;
    }

    setSending(true);
    try {
      const payload: SendChatMessageRequest = {
        body: trimmed,
        attachment_url: attachment?.url ?? null,
        attachment_name: attachment?.name ?? null,
      };
      const message = await postJson<SendChatMessageRequest, ChatMessageDto>(
        `/api/v1/chat/threads/${threadId}/messages`,
        payload,
      );
      setDraft('');
      setAttachment(null);
      setMessages((current) => {
        if (!current) return [message];
        if (current.some((existing) => existing.id === message.id)) return current;
        return [...current, message];
      });
      onRefreshThreads();
    } catch (error) {
      setSendError(errorMessage(error));
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msg: ChatMessageDto) => {
    try {
      const updated = await deleteJson<ChatMessageDto>(
        `/api/v1/chat/messages/${msg.id}`,
      );
      setMessages((current) =>
        current
          ? current.map((m) => (m.id === updated.id ? updated : m))
          : current,
      );
      if (editingMsg?.id === msg.id) {
        setEditingMsg(null);
        setDraft('');
      }
      onRefreshThreads();
    } catch (err) {
      setSendError(errorMessage(err));
    }
  };

  const submitReport = async () => {
    if (!reportTarget || reportBusy || reportReason.trim().length < 3) return;
    setReportBusy(true);
    try {
      await postJson<CreateModerationReportRequest, void>('/api/v1/reports', {
        target_type: 'chat_message',
        target_id: reportTarget.id,
        reason: reportReason.trim(),
      });
      setReportTarget(null);
      setReportReason('');
      setNotice(
        tr(
          'Wiadomość została zgłoszona do moderacji.',
          'Message reported for moderation.',
        ),
      );
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      setReportBusy(false);
    }
  };

  const openDirect = async (slug: string) => {
    if (dmBusy) return;
    setDmBusy(true);
    try {
      const payload: StartDirectChatRequest = { initial_message: null };
      const thread = await postJson<StartDirectChatRequest, ChatThreadSummary>(
        `/api/v1/chat/activities/${slug}/direct`,
        payload,
      );
      router.push(`/wiadomosci?watek=${thread.id}`);
    } finally {
      setDmBusy(false);
    }
  };

  const currentUserId = auth.user?.id ?? null;
  const isOrganizerHere = Boolean(
    detail?.members.some(
      (member) =>
        member.is_organizer &&
        currentUserId !== null &&
        member.user_id === currentUserId,
    ),
  );
  const canModerate =
    isOrganizerHere || Boolean(auth.user?.roles.includes('admin'));

  const canSend =
    !sending &&
    !uploading &&
    (editingMsg
      ? draft.trim() !== '' && Array.from(draft).length <= MAX_CHAT_MESSAGE_CHARS
      : (draft.trim() !== '' || attachment !== null) &&
        Array.from(draft).length <= MAX_CHAT_MESSAGE_CHARS);

  return (
    <Card
      padding="none"
      className="flex h-[calc(100vh-11rem)] min-h-[34rem] flex-col overflow-hidden"
    >
      {loadError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
          <p className="font-display text-base font-semibold text-ink">
            {tr('Nie udało się wczytać rozmowy.', 'Failed to load conversation.')}
          </p>
          <p role="alert" className="text-xs text-danger-600">
            {loadError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setReload((value) => value + 1)}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              {tr('Spróbuj ponownie', 'Try again')}
            </button>
            <Link href="/wiadomosci" className={composeButtonClasses('secondary', 'sm', false)}>
              {tr('Wróć do listy czatów', 'Back to chats')}
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {detail ? (
            (() => {
              const thread = detail.thread;
              const isDirect = thread.kind === 'direct';
              const showDmButton = !isDirect && !isOrganizerHere;

              return (
                <div className="border-b border-line bg-surface px-4 py-3">
                  <Link
                    href="/wiadomosci"
                    className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition-colors hover:text-brand-700 md:hidden"
                  >
                    <IconArrowLeft className="h-3.5 w-3.5" />
                    {tr('Wszystkie czaty', 'All chats')}
                  </Link>
                  <div className="flex items-center gap-3">
                    {threadCover(thread)}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h2 className="truncate font-display text-base font-semibold text-ink">
                          {threadDisplayTitle(thread)}
                        </h2>
                        <span className={threadKindBadgeClass(thread.kind)}>
                          {chatThreadKindLabelPl(thread.kind, locale)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-ink-secondary">
                        {isDirect
                          ? threadDisplaySubtitle(thread, locale)
                          : `${threadDisplaySubtitle(thread, locale)} · ${membersLabel(thread.member_count, locale)}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {showDmButton ? (
                        <button
                          type="button"
                          disabled={dmBusy}
                          onClick={() => openDirect(thread.activity_slug)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-brand-200 bg-brand-50 px-2.5 py-1 text-[11px] font-medium text-brand-700 transition-colors hover:bg-brand-100 cursor-pointer focus-ring disabled:opacity-50"
                        >
                          <IconMessage className="h-3 w-3" />
                          {tr('Napisz prywatnie', 'Message privately')}
                        </button>
                      ) : null}
                      <Link
                        href={`/zajecia/${thread.activity_slug}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-line px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-brand-600"
                      >
                        {tr('Zajęcia', 'Activity')}
                        <IconArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="border-b border-line px-4 py-3">
              <p className="text-sm text-ink-secondary">
                {tr('Wczytywanie rozmowy...', 'Loading conversation...')}
              </p>
            </div>
          )}

          <div className="flex-1 overflow-y-auto bg-canvas px-4 py-4">
            {notice ? (
              <div className="mb-3 flex items-center justify-between rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-700">
                <span>{notice}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  aria-label={tr('Zamknij powiadomienie', 'Dismiss notice')}
                  className="ml-2 cursor-pointer"
                >
                  <IconX className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            {hasMore ? (
              <div className="mb-4 flex justify-center">
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={() => void loadOlder()}
                  className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-3 text-xs')}
                >
                  {loadingOlder
                    ? tr('Ładowanie...', 'Loading...')
                    : tr('Załaduj starsze wiadomości', 'Load older messages')}
                </button>
              </div>
            ) : null}

            {messages === null ? (
              <div className="space-y-2">
                <div className="h-3 w-1/2 animate-pulse rounded bg-surface-subtle" />
                <div className="h-3 w-2/3 animate-pulse rounded bg-surface-subtle" />
                <p className="pt-2 text-xs text-ink-secondary">
                  {tr('Ładowanie wiadomości...', 'Loading messages...')}
                </p>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                  <IconSparkles className="h-5 w-5" />
                </span>
                <p className="text-sm font-medium text-ink">
                  {tr('Brak wiadomości', 'No messages yet')}
                </p>
                <p className="max-w-xs text-xs leading-relaxed text-ink-secondary">
                  {tr(
                    'Napisz pierwszą wiadomość do organizatora.',
                    'Send the first message to the organizer.',
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {messages.map((message) => (
                  <MessageRow
                    key={message.id}
                    message={message}
                    ownId={currentUserId}
                    canModerate={canModerate}
                    onStartEdit={(msg) => {
                      setEditingMsg(msg);
                      setAttachment(null);
                      setDraft(msg.body);
                    }}
                    onDelete={(msg) => void handleDeleteMessage(msg)}
                    onReport={(msg) => setReportTarget(msg)}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-line bg-surface px-4 py-3">
            {editingMsg ? (
              <div className="mb-2 flex items-center justify-between rounded-lg bg-brand-50 px-3 py-1.5 text-xs text-brand-700">
                <span>{tr('Edytujesz swoją wiadomość', 'Editing your message')}</span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMsg(null);
                    setDraft('');
                  }}
                  className="font-semibold hover:underline cursor-pointer"
                >
                  {tr('Anuluj', 'Cancel')}
                </button>
              </div>
            ) : null}

            {attachment ? (
              <div className="mb-2 flex items-center gap-2.5 rounded-lg border border-line bg-canvas p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={attachment.url}
                  alt={attachment.name}
                  className="h-12 w-12 rounded-md object-cover"
                />
                <span className="min-w-0 flex-1 truncate text-xs text-ink-secondary">
                  {attachment.name}
                </span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  className="rounded p-1 text-ink-muted hover:text-danger-600 cursor-pointer"
                  aria-label={tr('Usuń załącznik', 'Remove attachment')}
                >
                  <IconX className="h-4 w-4" />
                </button>
              </div>
            ) : null}

            {sendError ? (
              <p
                role="alert"
                className="mb-2 rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
              >
                {sendError}
              </p>
            ) : null}

            <div className="flex items-end gap-2">
              {!editingMsg ? (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      void uploadAttachment(file);
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label={tr('Dodaj zdjęcie', 'Add image')}
                    title={tr('Dodaj zdjęcie', 'Add image')}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-line bg-canvas text-ink-secondary transition-colors hover:border-brand-300 hover:text-brand-600 focus-ring disabled:opacity-50 cursor-pointer"
                  >
                    <IconCamera className="h-4 w-4" />
                  </button>
                </>
              ) : null}

              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === 'Enter' &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    void send();
                  }
                }}
                maxLength={MAX_CHAT_MESSAGE_CHARS}
                rows={2}
                placeholder={
                  editingMsg
                    ? tr('Zmień treść wiadomości...', 'Edit message...')
                    : tr('Napisz wiadomość...', 'Write a message...')
                }
                aria-label={tr('Treść wiadomości', 'Message text')}
                className="min-h-[2.75rem] flex-1 resize-none rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus-ring"
              />
              <button
                type="button"
                aria-label={
                  editingMsg
                    ? tr('Zapisz zmianę', 'Save edit')
                    : tr('Wyślij wiadomość', 'Send message')
                }
                title={
                  editingMsg
                    ? tr('Zapisz zmianę', 'Save edit')
                    : tr('Wyślij wiadomość', 'Send message')
                }
                disabled={!canSend}
                onClick={() => void send()}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-500 text-white shadow-xs transition-colors hover:bg-brand-600 focus-ring disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
              >
                <IconSend className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="text-[10px] text-ink-muted">
                {tr(
                  'Enter wysyła · Shift+Enter nowa linia · Live SSE',
                  'Enter to send · Shift+Enter for new line · Live SSE',
                )}
              </p>
              {Array.from(draft).length > 1800 ? (
                <span
                  className={
                    Array.from(draft).length > MAX_CHAT_MESSAGE_CHARS
                      ? 'text-[10px] font-semibold tabular-nums text-danger-600'
                      : 'text-[10px] tabular-nums text-ink-muted'
                  }
                >
                  {Array.from(draft).length}/{MAX_CHAT_MESSAGE_CHARS}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        title={tr('Zgłoś wiadomość', 'Report message')}
        subtitle={tr(
          'Opisz krótko powód zgłoszenia tej wiadomości moderatorowi.',
          'Briefly describe why you are reporting this message to a moderator.',
        )}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setReportTarget(null)}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Anuluj', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={reportBusy || reportReason.trim().length < 3}
              onClick={() => void submitReport()}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              {reportBusy
                ? tr('Wysyłanie...', 'Sending...')
                : tr('Wyślij zgłoszenie', 'Submit report')}
            </button>
          </>
        }
      >
        <textarea
          rows={4}
          maxLength={1000}
          value={reportReason}
          onChange={(event) => setReportReason(event.target.value)}
          placeholder={tr(
            'Np. spam, obraźliwa treść, próba oszustwa...',
            'E.g. spam, abusive content, scam attempt...',
          )}
          className="w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
        />
      </Modal>
    </Card>
  );
}

function ChatWorkspace({ selected }: { selected: string | null }) {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const [threads, setThreads] = useState<ChatThreadSummary[] | null>(null);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [threadsToken, setThreadsToken] = useState(0);
  const [filter, setFilter] = useState<ThreadFilter>('all');
  const [sseSyncTick, setSseSyncTick] = useState(0);
  const [incomingEvent, setIncomingEvent] = useState<ChatStreamEvent | null>(null);
  const selectedRef = useRef(selected);
  const currentUserIdRef = useRef(auth.user?.id ?? null);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  useEffect(() => {
    currentUserIdRef.current = auth.user?.id ?? null;
  }, [auth.user?.id]);

  const markThreadReadLocally = useCallback((readThreadId: string) => {
    setThreads((current) => {
      if (!current) return current;
      return current.map((t) =>
        t.id === readThreadId && t.unread_count > 0 ? { ...t, unread_count: 0 } : t,
      );
    });
  }, []);

  const refreshThreads = useCallback(() => {
    getJson<ChatThreadListResponse>('/api/v1/chat/threads')
      .then((payload) => {
        setChatUnreadTotal(payload.unread_total);
        setThreads(payload.items);
      })
      .catch(() => {
        // ignore transient errors
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setThreads(null);
    setThreadsError(null);

    getJson<ChatThreadListResponse>('/api/v1/chat/threads', {
      signal: controller.signal,
    })
      .then((payload) => {
        setChatUnreadTotal(payload.unread_total);
        setThreads(payload.items);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setThreadsError(errorMessage(error));
      });

    return () => {
      controller.abort();
    };
  }, [threadsToken]);

  // Reuse the single shared SSE stream and apply message DTOs incrementally (PERF-01)
  useEffect(() => {
    const unsubscribe = subscribeChatEvents((parsed) => {
      const currentSelected = selectedRef.current;
      if (parsed.kind === 'sync' || !parsed.thread_id) {
        refreshThreads();
        if (currentSelected) {
          setSseSyncTick((t) => t + 1);
        }
        return;
      }

      if (parsed.message) {
        const msg = parsed.message;
        const isCurrentThread = currentSelected === parsed.thread_id;
        const isFromOther = msg.author_user_id !== currentUserIdRef.current;
        let foundExistingThread = false;

        setThreads((current) => {
          if (!current) return current;
          const idx = current.findIndex((t) => t.id === parsed.thread_id);
          if (idx === -1) return current;
          foundExistingThread = true;
          const next = [...current];
          const prev = next[idx];
          const shouldIncrementUnread =
            parsed.kind === 'message_created' && isFromOther && !isCurrentThread;
          const updatedThread: ChatThreadSummary = {
            ...prev,
            unread_count: shouldIncrementUnread ? prev.unread_count + 1 : prev.unread_count,
            last_message:
              parsed.kind === 'message_created' || prev.last_message?.id === msg.id
                ? msg
                : prev.last_message,
            last_message_at:
              parsed.kind === 'message_created' ? msg.created_at : prev.last_message_at,
          };
          next[idx] = updatedThread;
          if (parsed.kind === 'message_created') {
            next.sort((a, b) =>
              (b.last_message_at ?? b.created_at).localeCompare(
                a.last_message_at ?? a.created_at,
              ),
            );
          }
          const nextUnreadTotal = next.reduce((sum, item) => sum + item.unread_count, 0);
          setChatUnreadTotal(nextUnreadTotal);
          return next;
        });

        if (!foundExistingThread) {
          refreshThreads();
        }
        if (isCurrentThread) {
          setIncomingEvent({ ...parsed });
        }
        return;
      }

      refreshThreads();
      if (currentSelected && parsed.thread_id === currentSelected) {
        setSseSyncTick((t) => t + 1);
      }
    });

    const fallback = window.setInterval(refreshThreads, 60_000);
    return () => {
      window.clearInterval(fallback);
      unsubscribe();
    };
  }, [refreshThreads]);

  const filtered = (threads ?? []).filter((thread) => matchesFilter(filter, thread.kind));

  return (
    <div className="grid gap-4 md:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)] md:items-start">
      <div className={selected ? 'hidden min-w-0 md:block' : 'block min-w-0'}>
        <Card padding="none" className="overflow-hidden">
          <div className="border-b border-line px-4 py-3">
            <h1 className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
              {tr('Wiadomości', 'Messages')}
            </h1>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {tr(
                'Grupy, czaty ogólne i wiadomości prywatne',
                'Groups, general chats and direct messages',
              )}
            </p>
            <div
              className="mt-3 flex flex-wrap gap-1.5"
              role="tablist"
              aria-label={tr('Filtr rozmów', 'Conversation filter')}
            >
              {FILTERS.map(([value, labelPl, labelEn]) => {
                const isActive = filter === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setFilter(value)}
                    className={
                      isActive
                        ? 'rounded-full bg-brand-500 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors cursor-pointer focus-ring'
                        : 'rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink cursor-pointer focus-ring'
                    }
                  >
                    {tr(labelPl, labelEn)}
                  </button>
                );
              })}
            </div>
          </div>

          {threadsError ? (
            <div className="space-y-3 p-4 text-center">
              <p className="text-sm font-medium text-ink">
                {tr('Nie udało się wczytać czatów.', 'Failed to load chats.')}
              </p>
              <p className="text-xs text-ink-secondary">{threadsError}</p>
              <button
                type="button"
                onClick={() => setThreadsToken((value) => value + 1)}
                className={composeButtonClasses('secondary', 'sm', false)}
              >
                {tr('Spróbuj ponownie', 'Try again')}
              </button>
            </div>
          ) : threads === null ? (
            <div className="space-y-2 p-4">
              <div className="flex gap-3">
                <div className="h-11 w-11 shrink-0 animate-pulse rounded-xl bg-surface-subtle" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-2/3 animate-pulse rounded bg-surface-subtle" />
                  <div className="h-3 w-full animate-pulse rounded bg-surface-subtle" />
                </div>
              </div>
              <p className="pt-2 text-xs text-ink-secondary">
                {tr('Ładowanie czatów...', 'Loading chats...')}
              </p>
            </div>
          ) : threads.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                <IconMessage className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
                {tr(
                  'Brak czatów. Zapisz się na zajęcia, aby dołączyć do czatu grupy.',
                  'No chats yet. Book an activity to join its group chat.',
                )}
              </p>
              <LinkButton href="/szukaj" variant="primary" size="sm" className="mt-4">
                {tr('Przeglądaj zajęcia', 'Browse activities')}
              </LinkButton>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm text-ink-secondary">
                {tr('Brak rozmów w tej kategorii.', 'No conversations in this category.')}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {filtered.map((thread) => {
                const active = selected === thread.id;
                const preview =
                  thread.last_message?.body ?? tr('Brak wiadomości', 'No messages yet');
                return (
                  <li key={thread.id}>
                    <Link
                      href={`/wiadomosci?watek=${thread.id}`}
                      className={
                        active
                          ? 'flex gap-3 border-l-2 border-brand-500 bg-brand-50 px-4 py-3 transition-colors dark:bg-brand-500/10'
                          : 'flex gap-3 border-l-2 border-transparent px-4 py-3 transition-colors hover:bg-surface-subtle'
                      }
                    >
                      {threadCover(thread)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-ink">
                            {threadDisplayTitle(thread)}
                          </p>
                          <span className="shrink-0 text-[10px] text-ink-muted">
                            {threadTimeLabel(thread, locale)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className={threadKindBadgeClass(thread.kind)}>
                            {chatThreadKindLabelPl(thread.kind, locale)}
                          </span>
                          <p className="truncate text-[11px] text-ink-secondary">
                            {threadDisplaySubtitle(thread, locale)}
                          </p>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p className="truncate text-xs text-ink-secondary">{preview}</p>
                          {thread.unread_count > 0 ? (
                            <span className="inline-flex min-w-[1.125rem] shrink-0 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold leading-[1.125rem] text-white">
                              {unreadLabel(thread.unread_count)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <div className={selected ? 'min-w-0' : 'hidden min-w-0 md:block'}>
        {selected ? (
          <Conversation
            threadId={selected}
            onRefreshThreads={refreshThreads}
            onMarkThreadReadLocally={markThreadReadLocally}
            sseSyncTick={sseSyncTick}
            incomingEvent={incomingEvent}
          />
        ) : (
          <Card padding="lg" className="flex min-h-[30rem] flex-col items-center justify-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
              <IconMessage className="h-6 w-6" />
            </div>
            <p className="mt-4 font-display text-lg font-semibold text-ink">
              {tr('Wybierz rozmowę', 'Select a conversation')}
            </p>
            <p className="mt-1 max-w-xs text-sm leading-relaxed text-ink-secondary">
              {tr(
                'Wybierz czat z listy, aby zobaczyć wiadomości i napisać do grupy.',
                'Pick a chat from the list to view messages and write to the group.',
              )}
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}

function ChatPageContent() {
  const auth = useAuth();
  const { tr } = useLocale();
  const searchParams = useSearchParams();
  const selected = searchParams.get('watek')?.trim() || null;

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1 py-8 sm:py-12">
        <Container>
          {!auth.loaded ? (
            <Card padding="lg" className="mx-auto max-w-xl">
              <div className="space-y-3">
                <div className="h-5 w-40 animate-pulse rounded bg-surface-subtle" />
                <div className="h-4 w-64 animate-pulse rounded bg-surface-subtle" />
              </div>
              <p className="mt-4 text-sm text-ink-secondary">
                {tr('Sprawdzanie sesji...', 'Checking session...')}
              </p>
            </Card>
          ) : !auth.user ? (
            <Card padding="lg" className="mx-auto max-w-xl text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                <IconMessage className="h-6 w-6" />
              </div>
              <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                {tr('Wiadomości', 'Messages')}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                {tr(
                  'Zaloguj się, aby pisać do organizatorów i uczestników swoich zajęć.',
                  'Log in to message organizers and participants of your activities.',
                )}
              </p>
              <div className="mt-6 flex flex-col gap-2.5">
                <LinkButton href="/logowanie" variant="primary" size="lg" fullWidth>
                  {tr('Zaloguj się', 'Log in')}
                </LinkButton>
                <LinkButton href="/rejestracja" variant="secondary" size="md" fullWidth>
                  {tr('Załóż darmowe konto', 'Create a free account')}
                </LinkButton>
              </div>
            </Card>
          ) : (
            <ChatWorkspace selected={selected} />
          )}
        </Container>
      </main>
      <Footer />
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={null}>
      <ChatPageContent />
    </Suspense>
  );
}
