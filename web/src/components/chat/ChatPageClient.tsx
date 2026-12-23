'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconArrowLeft,
  IconArrowRight,
  IconMessage,
  IconSend,
  IconSparkles,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { ApiError, errorMessage, getJson, postJson } from '@/lib/api';
import {
  chatThreadKindLabelPl,
  formatDatetimeLocalPl,
  initialOf,
  membersLabel,
  unreadLabel,
} from '@/lib/format';
import type {
  ChatMessageDto,
  ChatMessageListResponse,
  ChatThreadDetailResponse,
  ChatThreadKind,
  ChatThreadListResponse,
  ChatThreadSummary,
  ChatUnreadResponse,
  SendChatMessageRequest,
  StartDirectChatRequest,
} from '@/lib/types';
import { MAX_CHAT_MESSAGE_CHARS, normalizeChatMessage } from '@/lib/validation';
import { useAuth } from '@/providers/AuthProvider';

function threadTimeLabel(thread: ChatThreadSummary): string {
  return formatDatetimeLocalPl(thread.last_message_at ?? thread.created_at);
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

function threadDisplaySubtitle(thread: ChatThreadSummary): string {
  if (thread.kind === 'activity_general') return `Czat ogólny · ${thread.organizer_name}`;
  if (thread.kind === 'group') return `${thread.activity_title} · ${thread.organizer_name}`;
  return `Wiadomość prywatna · ${thread.activity_title}`;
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

const FILTERS: Array<[ThreadFilter, string]> = [
  ['all', 'Wszystkie'],
  ['group', 'Grupy'],
  ['general', 'Ogólne'],
  ['direct', 'Prywatne'],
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
}: {
  message: ChatMessageDto;
  ownId: string | null;
}) {
  const time = formatDatetimeLocalPl(message.created_at);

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

  if (isOwn) {
    return (
      <div className="flex flex-col items-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[var(--radius-panel)] rounded-br-md bg-brand-500 px-3.5 py-2 text-sm leading-relaxed text-white">
          {message.body}
        </div>
        <span className="mt-1 text-[10px] text-ink-muted">{time}</span>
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
      <div className="min-w-0">
        <p className="mb-0.5 text-[11px] font-medium text-ink-secondary">
          {message.author_name}
        </p>
        <div className="max-w-full whitespace-pre-wrap break-words rounded-[var(--radius-panel)] rounded-bl-md border border-line bg-surface px-3.5 py-2 text-sm leading-relaxed text-ink">
          {message.body}
        </div>
        <span className="mt-1 block text-[10px] text-ink-muted">{time}</span>
      </div>
    </div>
  );
}

function Conversation({
  threadId,
  onRefreshThreads,
}: {
  threadId: string;
  onRefreshThreads: () => void;
}) {
  const auth = useAuth();
  const router = useRouter();

  const [detail, setDetail] = useState<ChatThreadDetailResponse | null>(null);
  const [messages, setMessages] = useState<ChatMessageDto[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [dmBusy, setDmBusy] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const lastSignature = useRef('');

  useEffect(() => {
    let active = true;
    setDetail(null);
    setMessages(null);
    setLoadError(null);
    setSendError(null);
    lastSignature.current = '';

    getJson<ChatThreadDetailResponse>(`/api/v1/chat/threads/${threadId}`)
      .then((payload) => {
        if (!active) return;
        setDetail(payload);
        return getJson<ChatMessageListResponse>(
          `/api/v1/chat/threads/${threadId}/messages`,
        );
      })
      .then((payload) => {
        if (!active || !payload) return;
        setMessages(payload.items);
        lastSignature.current = payload.items.map((item) => item.id).join(',');
        postJson<undefined, ChatUnreadResponse>(
          `/api/v1/chat/threads/${threadId}/read`,
        ).catch(() => {
          // read receipts are best-effort
        });
        onRefreshThreads();
      })
      .catch((error: unknown) => {
        if (active) setLoadError(errorMessage(error));
      });

    return () => {
      active = false;
    };
  }, [threadId, reload, onRefreshThreads]);

  useEffect(() => {
    const handle = window.setInterval(() => {
      getJson<ChatMessageListResponse>(
        `/api/v1/chat/threads/${threadId}/messages`,
      )
        .then((payload) => {
          const signature = payload.items.map((item) => item.id).join(',');
          if (signature === lastSignature.current) return;
          lastSignature.current = signature;
          setMessages(payload.items);
          return postJson<undefined, ChatUnreadResponse>(
            `/api/v1/chat/threads/${threadId}/read`,
          );
        })
        .then(() => onRefreshThreads())
        .catch((error: unknown) => {
          if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
            setMessages(null);
            setDetail(null);
            setLoadError('Nie masz już dostępu do tej rozmowy.');
            onRefreshThreads();
          }
        });
    }, 4_000);

    return () => window.clearInterval(handle);
  }, [threadId, onRefreshThreads]);

  const send = async () => {
    if (sending) return;
    const validation = normalizeChatMessage(draft);
    if (!validation.ok) return;

    setSending(true);
    setSendError(null);
    try {
      const payload: SendChatMessageRequest = { body: validation.value };
      const message = await postJson<SendChatMessageRequest, ChatMessageDto>(
        `/api/v1/chat/threads/${threadId}/messages`,
        payload,
      );
      setDraft('');
      setMessages((current) => {
        if (!current) return current;
        if (current.some((existing) => existing.id === message.id)) return current;
        const next = [...current, message];
        lastSignature.current = next.map((item) => item.id).join(',');
        return next;
      });
      onRefreshThreads();
    } catch (error) {
      setSendError(errorMessage(error));
    } finally {
      setSending(false);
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

  const canSend =
    !sending &&
    draft.trim() !== '' &&
    Array.from(draft).length <= MAX_CHAT_MESSAGE_CHARS;

  return (
    <Card
      padding="none"
      className="flex h-[calc(100vh-11rem)] min-h-[34rem] flex-col overflow-hidden"
    >
      {loadError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
          <p className="font-display text-base font-semibold text-ink">
            Nie udało się wczytać rozmowy.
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
              Spróbuj ponownie
            </button>
            <Link href="/wiadomosci" className={composeButtonClasses('secondary', 'sm', false)}>
              Wróć do listy czatów
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {detail ? (
            (() => {
              const thread = detail.thread;
              const isDirect = thread.kind === 'direct';
              const currentUserId = auth.user?.id ?? null;
              const isOrganizerHere = detail.members.some(
                (member) =>
                  member.is_organizer &&
                  currentUserId !== null &&
                  member.user_id === currentUserId,
              );
              const showDmButton = !isDirect && !isOrganizerHere;

              return (
                <div className="border-b border-line bg-surface px-4 py-3">
                  <Link
                    href="/wiadomosci"
                    className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition-colors hover:text-brand-700 md:hidden"
                  >
                    <IconArrowLeft className="h-3.5 w-3.5" />
                    Wszystkie czaty
                  </Link>
                  <div className="flex items-center gap-3">
                    {threadCover(thread)}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h2 className="truncate font-display text-base font-semibold text-ink">
                          {threadDisplayTitle(thread)}
                        </h2>
                        <span className={threadKindBadgeClass(thread.kind)}>
                          {chatThreadKindLabelPl(thread.kind)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-ink-secondary">
                        {isDirect
                          ? threadDisplaySubtitle(thread)
                          : `${threadDisplaySubtitle(thread)} · ${membersLabel(thread.member_count)}`}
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
                          Napisz prywatnie
                        </button>
                      ) : null}
                      <Link
                        href={`/zajecia/${thread.activity_slug}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-line px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-brand-600"
                      >
                        Zajęcia
                        <IconArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="border-b border-line px-4 py-3">
              <p className="text-sm text-ink-secondary">Wczytywanie rozmowy...</p>
            </div>
          )}

          <div className="flex-1 overflow-y-auto bg-canvas px-4 py-4">
            {messages === null ? (
              <div className="space-y-2">
                <div className="h-3 w-1/2 animate-pulse rounded bg-surface-subtle" />
                <div className="h-3 w-2/3 animate-pulse rounded bg-surface-subtle" />
                <p className="pt-2 text-xs text-ink-secondary">Ładowanie wiadomości...</p>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                  <IconSparkles className="h-5 w-5" />
                </span>
                <p className="text-sm font-medium text-ink">Brak wiadomości</p>
                <p className="max-w-xs text-xs leading-relaxed text-ink-secondary">
                  Napisz pierwszą wiadomość do organizatora.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {messages.map((message) => (
                  <MessageRow
                    key={message.id}
                    message={message}
                    ownId={auth.user?.id ?? null}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-line bg-surface px-4 py-3">
            {sendError ? (
              <p
                role="alert"
                className="mb-2 rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
              >
                {sendError}
              </p>
            ) : null}
            <div className="flex items-end gap-2">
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
                placeholder="Napisz wiadomość..."
                aria-label="Treść wiadomości"
                className="min-h-[2.75rem] flex-1 resize-none rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus-ring"
              />
              <button
                type="button"
                aria-label="Wyślij wiadomość"
                title="Wyślij wiadomość"
                disabled={!canSend}
                onClick={() => void send()}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-500 text-white shadow-xs transition-colors hover:bg-brand-600 focus-ring disabled:pointer-events-none disabled:opacity-40"
              >
                <IconSend className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="text-[10px] text-ink-muted">
                Enter wysyła · Shift+Enter nowa linia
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
    </Card>
  );
}

function ChatWorkspace({ selected }: { selected: string | null }) {
  const [threads, setThreads] = useState<ChatThreadSummary[] | null>(null);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [threadsToken, setThreadsToken] = useState(0);
  const [filter, setFilter] = useState<ThreadFilter>('all');

  useEffect(() => {
    let active = true;
    setThreads(null);
    setThreadsError(null);

    getJson<ChatThreadListResponse>('/api/v1/chat/threads')
      .then((payload) => {
        if (active) setThreads(payload.items);
      })
      .catch((error: unknown) => {
        if (active) setThreadsError(errorMessage(error));
      });

    return () => {
      active = false;
    };
  }, [threadsToken]);

  useEffect(() => {
    const handle = window.setInterval(() => {
      getJson<ChatThreadListResponse>('/api/v1/chat/threads')
        .then((payload) => {
          setThreads((current) =>
            JSON.stringify(current) === JSON.stringify(payload.items)
              ? current
              : payload.items,
          );
        })
        .catch(() => {
          // transient polling failures are ignored
        });
    }, 4_000);

    return () => window.clearInterval(handle);
  }, []);

  const refreshThreads = useCallback(() => {
    getJson<ChatThreadListResponse>('/api/v1/chat/threads')
      .then((payload) => {
        setThreads((current) =>
          JSON.stringify(current) === JSON.stringify(payload.items)
            ? current
            : payload.items,
        );
      })
      .catch(() => {
        // ignore
      });
  }, []);

  const filtered = (threads ?? []).filter((thread) => matchesFilter(filter, thread.kind));

  return (
    <div className="grid gap-4 md:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)] md:items-start">
      <div className={selected ? 'hidden min-w-0 md:block' : 'block min-w-0'}>
        <Card padding="none" className="overflow-hidden">
          <div className="border-b border-line px-4 py-3">
            <h1 className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
              Wiadomości
            </h1>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Grupy, czaty ogólne i wiadomości prywatne
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filtr rozmów">
              {FILTERS.map(([value, label]) => {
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
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {threadsError ? (
            <div className="space-y-3 p-4 text-center">
              <p className="text-sm font-medium text-ink">Nie udało się wczytać czatów.</p>
              <p className="text-xs text-ink-secondary">{threadsError}</p>
              <button
                type="button"
                onClick={() => setThreadsToken((value) => value + 1)}
                className={composeButtonClasses('secondary', 'sm', false)}
              >
                Spróbuj ponownie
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
              <p className="pt-2 text-xs text-ink-secondary">Ładowanie czatów...</p>
            </div>
          ) : threads.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                <IconMessage className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
                Brak czatów. Zapisz się na zajęcia, aby dołączyć do czatu grupy.
              </p>
              <LinkButton href="/szukaj" variant="primary" size="sm" className="mt-4">
                Przeglądaj zajęcia
              </LinkButton>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm text-ink-secondary">Brak rozmów w tej kategorii.</p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {filtered.map((thread) => {
                const active = selected === thread.id;
                const preview = thread.last_message?.body ?? 'Brak wiadomości';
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
                            {threadTimeLabel(thread)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className={threadKindBadgeClass(thread.kind)}>
                            {chatThreadKindLabelPl(thread.kind)}
                          </span>
                          <p className="truncate text-[11px] text-ink-secondary">
                            {threadDisplaySubtitle(thread)}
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
          <Conversation threadId={selected} onRefreshThreads={refreshThreads} />
        ) : (
          <Card padding="lg" className="flex min-h-[30rem] flex-col items-center justify-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
              <IconMessage className="h-6 w-6" />
            </div>
            <p className="mt-4 font-display text-lg font-semibold text-ink">
              Wybierz rozmowę
            </p>
            <p className="mt-1 max-w-xs text-sm leading-relaxed text-ink-secondary">
              Wybierz czat z listy, aby zobaczyć wiadomości i napisać do grupy.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}

function ChatPageContent() {
  const auth = useAuth();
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
              <p className="mt-4 text-sm text-ink-secondary">Sprawdzanie sesji...</p>
            </Card>
          ) : !auth.user ? (
            <Card padding="lg" className="mx-auto max-w-xl text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                <IconMessage className="h-6 w-6" />
              </div>
              <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                Wiadomości
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                Zaloguj się, aby pisać do organizatorów i uczestników swoich zajęć.
              </p>
              <div className="mt-6 flex flex-col gap-2.5">
                <LinkButton href="/logowanie" variant="primary" size="lg" fullWidth>
                  Zaloguj się
                </LinkButton>
                <LinkButton href="/rejestracja" variant="secondary" size="md" fullWidth>
                  Załóż darmowe konto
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
