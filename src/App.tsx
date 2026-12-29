import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Compass,
  Flame,
  Home,
  Plus,
  X,
} from 'lucide-react';
import { CommentsPanel } from './components/CommentsPanel';
import { ExploreGrid } from './components/ExploreGrid';
import { UploadModal } from './components/UploadModal';
import { VideoSlide } from './components/VideoSlide';
import type { AuthorSummary, FeedTab, VideoPost } from './types';
import {
  deleteUploadedVideo,
  fetchAuthors,
  fetchVideos,
  postComment,
  recordVideoView,
  toggleLikeVideo,
} from './utils/api';
import {
  formatCompactCount,
  getNicknameColor,
  getNicknameInitials,
} from './utils/format';
import {
  getDeleteTokens,
  getLikedVideoIds,
  getSavedNickname,
  getSavedVideoIds,
  removeDeleteToken,
  saveLikedVideoIds,
  saveSavedVideoIds,
  setSavedNickname,
  storeDeleteToken,
} from './utils/storage';

export default function App() {
  const [videos, setVideos] = useState<VideoPost[]>([]);
  const [authors, setAuthors] = useState<AuthorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<FeedTab>('feed');
  const [selectedAuthor, setSelectedAuthor] = useState<string | null>(null);
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [autoMuted, setAutoMuted] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [mobileCommentsOpen, setMobileCommentsOpen] = useState(false);

  const [defaultNickname, setDefaultNickname] = useState<string>(() => getSavedNickname());
  const [likedIds, setLikedIds] = useState<Set<string>>(() => getLikedVideoIds());
  const [savedIds, setSavedIds] = useState<Set<string>>(() => getSavedVideoIds());
  const [deleteTokens, setDeleteTokens] = useState<Record<string, string>>(() =>
    getDeleteTokens()
  );

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Map<string, HTMLElement>>(new Map());
  const pendingScrollVideoIdRef = useRef<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2800);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [vids, auths] = await Promise.all([
        fetchVideos({ sort: 'new' }),
        fetchAuthors(),
      ]);
      setVideos(vids);
      setAuthors(auths);

      // Deep-link support (?v=videoId)
      const params = new URLSearchParams(window.location.search);
      const targetId = params.get('v');
      if (targetId && vids.some((v) => v.id === targetId)) {
        pendingScrollVideoIdRef.current = targetId;
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Не удалось загрузить данные');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Compute the ordered vertical feed list for Feed / Popular modes
  const feedVideos = useMemo(() => {
    let list = videos.slice();
    if (selectedTagFilter) {
      list = list.filter((v) =>
        v.tags.some((t) => t.toLowerCase() === selectedTagFilter.toLowerCase())
      );
    }
    if (activeTab === 'popular') {
      list.sort((a, b) => b.likesCount - a.likesCount || b.viewsCount - a.viewsCount);
    } else {
      list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    }
    return list;
  }, [videos, activeTab, selectedTagFilter]);

  const isPlayerView = !selectedAuthor && (activeTab === 'feed' || activeTab === 'popular');
  const activeVideo = isPlayerView ? feedVideos[activeIndex] ?? feedVideos[0] ?? null : null;

  // Keep activeIndex in bounds when feed changes
  useEffect(() => {
    if (activeIndex >= feedVideos.length && feedVideos.length > 0) {
      setActiveIndex(0);
    }
  }, [feedVideos.length, activeIndex]);

  // Scroll to a specific video when requested (e.g. clicking a grid card or uploading)
  useEffect(() => {
    const targetId = pendingScrollVideoIdRef.current;
    if (!targetId || !isPlayerView) return;
    const idx = feedVideos.findIndex((v) => v.id === targetId);
    if (idx !== -1) {
      setActiveIndex(idx);
      const el = slideRefs.current.get(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
      }
      pendingScrollVideoIdRef.current = null;
    }
  }, [feedVideos, isPlayerView]);

  // Track active slide via IntersectionObserver inside scroll-snap container
  useEffect(() => {
    if (!isPlayerView) return;
    const root = feedScrollRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idxAttr = entry.target.getAttribute('data-index');
            if (idxAttr !== null) {
              const idx = Number.parseInt(idxAttr, 10);
              if (!Number.isNaN(idx)) {
                setActiveIndex(idx);
              }
            }
          }
        }
      },
      { root, threshold: 0.6 }
    );

    feedVideos.forEach((v) => {
      const node = slideRefs.current.get(v.id);
      if (node) observer.observe(node);
    });

    return () => observer.disconnect();
  }, [feedVideos, isPlayerView]);

  const scrollToSlide = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(feedVideos.length - 1, nextIndex));
      const target = feedVideos[clamped];
      if (!target) return;
      const node = slideRefs.current.get(target.id);
      if (node) {
        node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setActiveIndex(clamped);
    },
    [feedVideos]
  );

  // Keyboard shortcuts (ArrowUp / ArrowDown / M)
  useEffect(() => {
    if (!isPlayerView || uploadOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToSlide(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToSlide(activeIndex - 1);
      } else if (e.key.toLowerCase() === 'm') {
        setAutoMuted(false);
        setIsMuted((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPlayerView, uploadOpen, activeIndex, scrollToSlide]);

  const handleToggleLike = useCallback(
    async (videoId: string, forceLike = false) => {
      const currentlyLiked = likedIds.has(videoId);
      if (forceLike && currentlyLiked) return;

      const action = currentlyLiked ? 'unlike' : 'like';
      const nextLiked = new Set(likedIds);
      if (action === 'like') nextLiked.add(videoId);
      else nextLiked.delete(videoId);

      setLikedIds(nextLiked);
      saveLikedVideoIds(nextLiked);

      // Optimistic count update
      setVideos((prev) =>
        prev.map((v) =>
          v.id === videoId
            ? {
                ...v,
                likesCount: Math.max(0, v.likesCount + (action === 'like' ? 1 : -1)),
              }
            : v
        )
      );

      try {
        const serverCount = await toggleLikeVideo(videoId, action);
        setVideos((prev) =>
          prev.map((v) => (v.id === videoId ? { ...v, likesCount: serverCount } : v))
        );
      } catch {
        // Keep optimistic state silently if offline
      }
    },
    [likedIds]
  );

  const handleToggleSave = useCallback(
    (videoId: string) => {
      const next = new Set(savedIds);
      if (next.has(videoId)) {
        next.delete(videoId);
        showToast('Убрано из сохранённых');
      } else {
        next.add(videoId);
        showToast('Добавлено в сохранённые');
      }
      setSavedIds(next);
      saveSavedVideoIds(next);
    },
    [savedIds, showToast]
  );

  const handleViewed = useCallback(async (videoId: string) => {
    const updatedViews = await recordVideoView(videoId);
    if (updatedViews !== null) {
      setVideos((prev) =>
        prev.map((v) => (v.id === videoId ? { ...v, viewsCount: updatedViews } : v))
      );
    }
  }, []);

  const handleShare = useCallback(
    async (video: VideoPost) => {
      const url = `${window.location.origin}${window.location.pathname}?v=${encodeURIComponent(
        video.id
      )}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast(`Ссылка на видео @${video.nickname} скопирована`);
      } catch {
        showToast(`Ролик @${video.nickname} готов к отправке`);
      }
    },
    [showToast]
  );

  const handleChangeNickname = useCallback((nick: string) => {
    const clean = nick.trim().replace(/^@+/, '');
    if (clean) {
      setDefaultNickname(clean);
      setSavedNickname(clean);
    }
  }, []);

  const handleAddComment = useCallback(
    async (videoId: string, nickname: string, text: string) => {
      const newComment = await postComment(videoId, nickname, text);
      setVideos((prev) =>
        prev.map((v) =>
          v.id === videoId ? { ...v, comments: [...v.comments, newComment] } : v
        )
      );
      showToast('Комментарий опубликован');
    },
    [showToast]
  );

  const handleUploaded = useCallback(
    (video: VideoPost, deleteToken: string, nick: string) => {
      handleChangeNickname(nick);
      storeDeleteToken(video.id, deleteToken);
      setDeleteTokens(getDeleteTokens());

      setVideos((prev) => [video, ...prev]);
      fetchAuthors()
        .then(setAuthors)
        .catch(() => {});

      setAutoMuted(false);
      setIsMuted(false);
      setUploadOpen(false);
      setSelectedAuthor(null);
      setSelectedTagFilter(null);
      setActiveTab('feed');
      pendingScrollVideoIdRef.current = video.id;
      setActiveIndex(0);
      showToast(`Видео опубликовано под ником @${video.nickname}`);
    },
    [handleChangeNickname, showToast]
  );

  const handleDeleteVideo = useCallback(
    async (videoId: string) => {
      const token = deleteTokens[videoId];
      if (!token) return;
      try {
        await deleteUploadedVideo(videoId, token);
        removeDeleteToken(videoId);
        setDeleteTokens(getDeleteTokens());
        setVideos((prev) => prev.filter((v) => v.id !== videoId));
        fetchAuthors()
          .then(setAuthors)
          .catch(() => {});
        showToast('Видео удалено из ленты');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Не удалось удалить видео');
      }
    },
    [deleteTokens, showToast]
  );

  const handleOpenVideoFromGrid = useCallback((videoId: string) => {
    setAutoMuted(false);
    setIsMuted(false);
    setSelectedAuthor(null);
    setSelectedTagFilter(null);
    setActiveTab('feed');
    pendingScrollVideoIdRef.current = videoId;
  }, []);

  const handleToggleMute = useCallback(() => {
    setAutoMuted(false);
    setIsMuted((prev) => !prev);
  }, []);

  const handleAutoplayMuted = useCallback(() => {
    setIsMuted(true);
    setAutoMuted(true);
  }, []);

  const handleUnlockAutoMute = useCallback(() => {
    setAutoMuted(false);
    setIsMuted(false);
  }, []);

  const handleSelectTag = useCallback((tag: string) => {
    setSelectedAuthor(null);
    setSelectedTagFilter(tag);
    setActiveTab('feed');
    setActiveIndex(0);
    if (feedScrollRef.current) {
      feedScrollRef.current.scrollTo({ top: 0 });
    }
  }, []);

  const ownedIds = useMemo(() => new Set(Object.keys(deleteTokens)), [deleteTokens]);

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#09090B] text-[#F4F4F6]">
      {/* Desktop Left Navigation Rail (240px) */}
      <aside className="hidden lg:flex h-full w-[240px] shrink-0 flex-col justify-between border-r border-white/[0.07] bg-[#0B0B0E] px-4 py-6">
        <div className="space-y-6">
          {/* Wordmark */}
          <button
            type="button"
            onClick={() => {
              setSelectedAuthor(null);
              setSelectedTagFilter(null);
              setActiveTab('feed');
              scrollToSlide(0);
            }}
            className="flex items-center gap-2.5 px-2 text-left cursor-pointer"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FE2C55] text-sm font-extrabold text-white">
              К
            </span>
            <span className="text-xl font-extrabold tracking-tight text-white whitespace-nowrap">
              Кадр
            </span>
          </button>

          {/* Primary Navigation Links */}
          <nav className="space-y-1" aria-label="Основная навигация">
            <DesktopNavItem
              icon={<Home className="h-5 w-5" />}
              label="Лента"
              active={!selectedAuthor && activeTab === 'feed'}
              onClick={() => {
                setSelectedAuthor(null);
                setActiveTab('feed');
              }}
            />
            <DesktopNavItem
              icon={<Flame className="h-5 w-5" />}
              label="Популярное"
              active={!selectedAuthor && activeTab === 'popular'}
              onClick={() => {
                setSelectedAuthor(null);
                setActiveTab('popular');
              }}
            />
            <DesktopNavItem
              icon={<Compass className="h-5 w-5" />}
              label="Обзор"
              active={!selectedAuthor && activeTab === 'explore'}
              onClick={() => {
                setSelectedAuthor(null);
                setActiveTab('explore');
              }}
            />
            <DesktopNavItem
              icon={<Bookmark className="h-5 w-5" />}
              label="Моё"
              active={!selectedAuthor && activeTab === 'saved'}
              onClick={() => {
                setSelectedAuthor(null);
                setActiveTab('saved');
              }}
            />
          </nav>

          {/* Primary CTA: Upload Without Account */}
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#FE2C55] px-4 text-sm font-bold text-white transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4.5 w-4.5 stroke-[2.5]" />
            Выложить видео
          </button>

          {/* Active Nicknames Directory */}
          {authors.length > 0 && (
            <div className="border-t border-white/[0.07] pt-5">
              <p className="mb-2.5 px-2 text-xs font-semibold text-[#71717A]">
                Авторы в эфире
              </p>
              <div className="space-y-1 max-h-[260px] overflow-y-auto no-scrollbar">
                {authors.slice(0, 7).map((author) => {
                  const color = getNicknameColor(author.nickname);
                  const isSelected =
                    selectedAuthor?.toLowerCase() === author.nickname.toLowerCase();
                  return (
                    <button
                      key={author.nickname}
                      type="button"
                      onClick={() => setSelectedAuthor(author.nickname)}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-white/[0.09] text-white'
                          : 'text-[#D4D4D8] hover:bg-white/[0.04]'
                      }`}
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                        style={{ backgroundColor: color.bg, color: color.text }}
                      >
                        {getNicknameInitials(author.nickname)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold">
                          @{author.nickname}
                        </span>
                        <span className="block text-[11px] font-mono-tabular text-[#71717A]">
                          {formatCompactCount(author.totalLikes)} лайков
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Nickname Hint (No Login) */}
        <div className="border-t border-white/[0.07] pt-4 px-2">
          <p className="text-[11px] leading-relaxed text-[#71717A]">
            {defaultNickname ? (
              <>
                Ваш ник: <span className="font-semibold text-[#D4D4D8]">@{defaultNickname}</span>
              </>
            ) : (
              'Без аккаунтов — просто подпишите видео своим ником.'
            )}
          </p>
        </div>
      </aside>

      {/* Main Content Stage */}
      <main className="relative flex flex-1 min-w-0 h-full overflow-hidden">
        {/* Mobile Floating Top Switcher (compact, only on player view) */}
        {isPlayerView && (
          <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex h-13 items-center justify-center px-4 lg:hidden">
            <div className="pointer-events-auto flex items-center gap-5 rounded-full bg-black/35 px-5 py-1.5 backdrop-blur-md">
              <button
                type="button"
                onClick={() => {
                  setSelectedTagFilter(null);
                  setActiveTab('feed');
                }}
                className={`text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'feed'
                    ? 'text-white'
                    : 'text-white/60 hover:text-white/90'
                }`}
              >
                Лента
              </button>
              <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  setSelectedTagFilter(null);
                  setActiveTab('popular');
                }}
                className={`text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'popular'
                    ? 'text-white'
                    : 'text-white/60 hover:text-white/90'
                }`}
              >
                Популярное
              </button>
            </div>
          </header>
        )}

        {/* Active Hashtag Filter Bar inside Feed */}
        {isPlayerView && selectedTagFilter && (
          <div className="fixed left-1/2 top-14 lg:top-4 z-30 -translate-x-1/2 lg:left-[calc(240px+(100%-240px-360px)/2)]">
            <div className="flex items-center gap-2 rounded-full bg-[#18181D]/90 px-3.5 py-1.5 text-xs font-semibold text-white ring-1 ring-white/15 backdrop-blur-md">
              <span>#{selectedTagFilter}</span>
              <button
                type="button"
                onClick={() => setSelectedTagFilter(null)}
                aria-label="Сбросить фильтр по тегу"
                className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-white/15 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex h-full w-full items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/15 border-t-[#FE2C55]" />
              <p className="text-xs text-[#A1A1AA]">Загружаем ленту...</p>
            </div>
          </div>
        ) : loadError ? (
          <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
            <p className="text-sm font-semibold text-white">{loadError}</p>
            <button
              type="button"
              onClick={loadData}
              className="mt-4 h-10 rounded-xl bg-[#FE2C55] px-5 text-xs font-bold text-white cursor-pointer"
            >
              Повторить
            </button>
          </div>
        ) : selectedAuthor ? (
          <ExploreGrid
            mode="author"
            videos={videos}
            authors={authors}
            authorNickname={selectedAuthor}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            savedIds={savedIds}
            ownedIds={ownedIds}
            onOpenVideo={handleOpenVideoFromGrid}
            onSelectAuthor={setSelectedAuthor}
            onBackFromAuthor={() => setSelectedAuthor(null)}
            onOpenUpload={() => setUploadOpen(true)}
            onDeleteVideo={handleDeleteVideo}
          />
        ) : activeTab === 'explore' ? (
          <ExploreGrid
            mode="explore"
            videos={videos}
            authors={authors}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            savedIds={savedIds}
            ownedIds={ownedIds}
            onOpenVideo={handleOpenVideoFromGrid}
            onSelectAuthor={setSelectedAuthor}
            onOpenUpload={() => setUploadOpen(true)}
            onDeleteVideo={handleDeleteVideo}
          />
        ) : activeTab === 'saved' ? (
          <ExploreGrid
            mode="saved"
            videos={videos}
            authors={authors}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            savedIds={savedIds}
            ownedIds={ownedIds}
            onOpenVideo={handleOpenVideoFromGrid}
            onSelectAuthor={setSelectedAuthor}
            onOpenUpload={() => setUploadOpen(true)}
            onDeleteVideo={handleDeleteVideo}
          />
        ) : feedVideos.length === 0 ? (
          <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
            <div className="flex max-w-sm flex-col items-center rounded-2xl bg-[#121215] p-8 ring-1 ring-white/[0.08]">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FE2C55]/15 text-[#FE2C55]">
                <Plus className="h-6 w-6" />
              </div>
              <h1 className="mt-4 text-lg font-bold tracking-tight text-white">
                {selectedTagFilter
                  ? `По тегу #${selectedTagFilter} пока нет видео`
                  : 'В ленте пока нет видео'}
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                {selectedTagFilter
                  ? 'Сбросьте фильтр или выложите ролик с этим тегом первым.'
                  : 'Здесь только ролики от пользователей. Аккаунт не нужен — просто загрузите вертикальное видео и подпишите своим ником.'}
              </p>
              <div className="mt-5 flex items-center gap-3">
                {selectedTagFilter && (
                  <button
                    type="button"
                    onClick={() => setSelectedTagFilter(null)}
                    className="h-11 rounded-xl bg-[#1A1A20] px-4 text-xs font-semibold text-white hover:bg-[#23232B] cursor-pointer"
                  >
                    Показать всю ленту
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="h-11 rounded-xl bg-[#FE2C55] px-5 text-sm font-bold text-white hover:opacity-90 transition-opacity cursor-pointer"
                >
                  Выложить видео
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Vertical Snap-Scroll Feed Player */
          <div className="relative flex flex-1 min-w-0 h-full">
            <div
              ref={feedScrollRef}
              className="h-full w-full snap-y snap-mandatory overflow-y-scroll no-scrollbar"
            >
              {feedVideos.map((video, idx) => (
                <section
                  key={video.id}
                  data-index={idx}
                  ref={(node) => {
                    if (node) slideRefs.current.set(video.id, node);
                    else slideRefs.current.delete(video.id);
                  }}
                  className="h-[100dvh] w-full snap-start snap-always"
                >
                  <VideoSlide
                    video={video}
                    isActive={idx === activeIndex && !uploadOpen}
                    isMuted={isMuted}
                    autoMuted={autoMuted}
                    isLiked={likedIds.has(video.id)}
                    isSaved={savedIds.has(video.id)}
                    canDelete={ownedIds.has(video.id)}
                    onToggleMute={handleToggleMute}
                    onAutoplayMuted={handleAutoplayMuted}
                    onUnlockAutoMute={handleUnlockAutoMute}
                    onToggleLike={handleToggleLike}
                    onToggleSave={handleToggleSave}
                    onOpenComments={() => setMobileCommentsOpen(true)}
                    onShare={handleShare}
                    onSelectAuthor={setSelectedAuthor}
                    onSelectTag={handleSelectTag}
                    onDelete={handleDeleteVideo}
                    onViewed={handleViewed}
                  />
                </section>
              ))}
            </div>

            {/* Desktop Prev / Next Vertical Step Controls */}
            {feedVideos.length > 1 && (
              <div className="hidden lg:flex flex-col gap-2.5 absolute right-4 top-1/2 -translate-y-1/2 z-30">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  onClick={() => scrollToSlide(activeIndex - 1)}
                  aria-label="Предыдущее видео"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#18181D] text-white ring-1 ring-white/10 transition-colors hover:bg-[#24242B] disabled:opacity-30 cursor-pointer"
                >
                  <ChevronUp className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  disabled={activeIndex >= feedVideos.length - 1}
                  onClick={() => scrollToSlide(activeIndex + 1)}
                  aria-label="Следующее видео"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#18181D] text-white ring-1 ring-white/10 transition-colors hover:bg-[#24242B] disabled:opacity-30 cursor-pointer"
                >
                  <ChevronDown className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Desktop Live Right Comments Panel */}
        {isPlayerView && activeVideo && (
          <CommentsPanel
            mode="sidebar"
            video={activeVideo}
            defaultNickname={defaultNickname}
            onChangeNickname={handleChangeNickname}
            onAddComment={handleAddComment}
            onSelectAuthor={setSelectedAuthor}
            onSelectTag={handleSelectTag}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (60px height — well within 15% cap) */}
      <nav
        aria-label="Нижняя навигация"
        className="fixed inset-x-0 bottom-0 z-40 grid h-[60px] grid-cols-5 items-center border-t border-white/[0.08] bg-[#09090B]/92 backdrop-blur-md lg:hidden"
      >
        <MobileTabItem
          icon={<Home className="h-5 w-5" />}
          label="Лента"
          active={!selectedAuthor && activeTab === 'feed'}
          onClick={() => {
            setSelectedAuthor(null);
            setActiveTab('feed');
          }}
        />
        <MobileTabItem
          icon={<Flame className="h-5 w-5" />}
          label="Топ"
          active={!selectedAuthor && activeTab === 'popular'}
          onClick={() => {
            setSelectedAuthor(null);
            setActiveTab('popular');
          }}
        />
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            aria-label="Выложить видео"
            className="flex h-10 w-13 items-center justify-center rounded-xl bg-[#FE2C55] text-white shadow-lg shadow-[#FE2C55]/25 active:scale-95 transition-transform cursor-pointer"
          >
            <Plus className="h-5 w-5 stroke-[2.6]" />
          </button>
        </div>
        <MobileTabItem
          icon={<Compass className="h-5 w-5" />}
          label="Обзор"
          active={!selectedAuthor && activeTab === 'explore'}
          onClick={() => {
            setSelectedAuthor(null);
            setActiveTab('explore');
          }}
        />
        <MobileTabItem
          icon={<Bookmark className="h-5 w-5" />}
          label="Моё"
          active={!selectedAuthor && activeTab === 'saved'}
          onClick={() => {
            setSelectedAuthor(null);
            setActiveTab('saved');
          }}
        />
      </nav>

      {/* Mobile / Tablet Comments Bottom Sheet */}
      {mobileCommentsOpen && activeVideo && (
        <CommentsPanel
          mode="drawer"
          video={activeVideo}
          defaultNickname={defaultNickname}
          onChangeNickname={handleChangeNickname}
          onAddComment={handleAddComment}
          onSelectAuthor={(nick) => {
            setMobileCommentsOpen(false);
            setSelectedAuthor(nick);
          }}
          onSelectTag={(tag) => {
            setMobileCommentsOpen(false);
            handleSelectTag(tag);
          }}
          onClose={() => setMobileCommentsOpen(false)}
        />
      )}

      {/* Upload Video Modal */}
      {uploadOpen && (
        <UploadModal
          defaultNickname={defaultNickname}
          onClose={() => setUploadOpen(false)}
          onUploaded={handleUploaded}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#18181D] px-4 py-2.5 text-xs font-semibold text-white ring-1 ring-white/15 shadow-xl whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

interface DesktopNavItemProps {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}

const DesktopNavItem: React.FC<DesktopNavItemProps> = ({
  icon,
  label,
  active,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
      active
        ? 'bg-white/[0.08] text-white'
        : 'text-[#A1A1AA] hover:bg-white/[0.04] hover:text-white'
    }`}
  >
    <span className={active ? 'text-[#FE2C55]' : ''}>{icon}</span>
    <span>{label}</span>
  </button>
);

interface MobileTabItemProps {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}

const MobileTabItem: React.FC<MobileTabItemProps> = ({
  icon,
  label,
  active,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
      active ? 'text-white' : 'text-[#71717A]'
    }`}
  >
    <span className={active ? 'text-[#FE2C55]' : ''}>{icon}</span>
    <span className="text-[10px] font-medium tracking-tight">{label}</span>
  </button>
);
