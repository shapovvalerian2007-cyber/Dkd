import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  Heart,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AuthorSummary, VideoPost } from '../types';
import {
  formatCompactCount,
  formatRelativeTime,
  getNicknameColor,
  getNicknameInitials,
  isSafeMediaUrl,
} from '../utils/format';

interface ExploreGridProps {
  mode: 'explore' | 'saved' | 'author';
  videos: VideoPost[];
  authors: AuthorSummary[];
  authorNickname?: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  savedIds: Set<string>;
  ownedIds: Set<string>;
  onOpenVideo: (videoId: string) => void;
  onSelectAuthor: (nickname: string) => void;
  onBackFromAuthor?: () => void;
  onOpenUpload: () => void;
  onDeleteVideo: (videoId: string) => void;
}

export const ExploreGrid: React.FC<ExploreGridProps> = ({
  mode,
  videos,
  authors,
  authorNickname,
  searchQuery,
  onSearchChange,
  savedIds,
  ownedIds,
  onOpenVideo,
  onSelectAuthor,
  onBackFromAuthor,
  onOpenUpload,
  onDeleteVideo,
}) => {
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [savedSubTab, setSavedSubTab] = useState<'mine' | 'bookmarks'>('mine');

  const topTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of videos) {
      for (const t of v.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag]) => tag);
  }, [videos]);

  const displayedVideos = useMemo(() => {
    if (mode === 'author' && authorNickname) {
      return videos.filter(
        (v) => v.nickname.toLowerCase() === authorNickname.toLowerCase()
      );
    }

    if (mode === 'saved') {
      if (savedSubTab === 'mine') {
        return videos.filter((v) => ownedIds.has(v.id));
      }
      return videos.filter((v) => savedIds.has(v.id));
    }

    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      if (selectedTag && !v.tags.includes(selectedTag)) return false;
      if (!q) return true;
      return (
        v.nickname.toLowerCase().includes(q) ||
        v.caption.toLowerCase().includes(q) ||
        v.soundTitle.toLowerCase().includes(q) ||
        v.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [mode, authorNickname, videos, savedSubTab, ownedIds, savedIds, searchQuery, selectedTag]);

  const authorStats = useMemo(() => {
    if (mode !== 'author' || !authorNickname) return null;
    const list = videos.filter(
      (v) => v.nickname.toLowerCase() === authorNickname.toLowerCase()
    );
    return {
      count: list.length,
      likes: list.reduce((sum, v) => sum + v.likesCount, 0),
      views: list.reduce((sum, v) => sum + v.viewsCount, 0),
    };
  }, [mode, authorNickname, videos]);

  return (
    <div className="h-full w-full overflow-y-auto px-4 pt-5 pb-24 lg:px-8 lg:py-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header Area by Mode */}
        {mode === 'author' && authorNickname && authorStats && (
          <div className="space-y-4 border-b border-white/[0.08] pb-6">
            {onBackFromAuthor && (
              <button
                type="button"
                onClick={onBackFromAuthor}
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                Вернуться в ленту
              </button>
            )}
            <div className="flex items-center gap-4">
              <div
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-lg font-bold ring-1 ring-white/15"
                style={{
                  backgroundColor: getNicknameColor(authorNickname).bg,
                  color: getNicknameColor(authorNickname).text,
                }}
              >
                {getNicknameInitials(authorNickname)}
              </div>
              <div className="min-w-0">
                <h1 className="text-2xl font-extrabold tracking-tight text-white truncate">
                  @{authorNickname}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-[#A1A1AA]">
                  <span className="font-mono-tabular">
                    {authorStats.count} видео
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {formatCompactCount(authorStats.likes)} лайков
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {formatCompactCount(authorStats.views)} просмотров
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {mode === 'explore' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight text-white">
                  Обзор роликов
                </h1>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Поиск по никам авторов, описаниям и темам
                </p>
              </div>
              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Найти @ник или #тег..."
                  className="h-11 w-full rounded-xl bg-[#141418] pl-10 pr-9 text-sm text-white placeholder-[#71717A] ring-1 ring-white/[0.08] focus:outline-none focus:ring-[#FE2C55]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Очистить поиск"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md text-[#A1A1AA] hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Tag Filter Controls */}
            {topTags.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setSelectedTag(null)}
                  className={`h-9 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedTag === null
                      ? 'bg-[#FE2C55] text-white'
                      : 'bg-[#16161B] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  Все темы
                </button>
                {topTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
                    className={`h-9 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedTag === tag
                        ? 'bg-white text-[#09090B]'
                        : 'bg-[#16161B] text-[#D4D4D8] hover:bg-[#1F1F26]'
                    }`}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}

            {/* Active Authors Row */}
            {authors.length > 0 && !searchQuery && !selectedTag && (
              <div className="pt-1">
                <h2 className="mb-2.5 text-xs font-semibold text-[#A1A1AA]">
                  Авторы в ленте
                </h2>
                <div className="flex items-center gap-3 overflow-x-auto pb-2 no-scrollbar">
                  {authors.slice(0, 10).map((a) => {
                    const color = getNicknameColor(a.nickname);
                    return (
                      <button
                        key={a.nickname}
                        type="button"
                        onClick={() => onSelectAuthor(a.nickname)}
                        className="flex shrink-0 items-center gap-2.5 rounded-xl bg-[#141418] px-3 py-2 ring-1 ring-white/[0.06] hover:bg-[#1C1C22] transition-colors cursor-pointer"
                      >
                        <span
                          className="flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold"
                          style={{ backgroundColor: color.bg, color: color.text }}
                        >
                          {getNicknameInitials(a.nickname)}
                        </span>
                        <span className="text-left">
                          <span className="block text-xs font-semibold text-white whitespace-nowrap">
                            @{a.nickname}
                          </span>
                          <span className="block text-[11px] font-mono-tabular text-[#71717A] whitespace-nowrap">
                            {a.videosCount} видео · {formatCompactCount(a.totalLikes)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'saved' && (
          <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white">
                Мои ролики и закладки
              </h1>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                Хранятся локально в этом браузере — аккаунт не требуется
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-[#141418] p-1 ring-1 ring-white/[0.07]">
              <button
                type="button"
                onClick={() => setSavedSubTab('mine')}
                className={`h-9 rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  savedSubTab === 'mine'
                    ? 'bg-[#222228] text-white'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Выложенные ({videos.filter((v) => ownedIds.has(v.id)).length})
              </button>
              <button
                type="button"
                onClick={() => setSavedSubTab('bookmarks')}
                className={`h-9 rounded-lg px-4 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  savedSubTab === 'bookmarks'
                    ? 'bg-[#222228] text-white'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Сохранённые ({videos.filter((v) => savedIds.has(v.id)).length})
              </button>
            </div>
          </div>
        )}

        {/* 9:16 Video Card Grid */}
        {displayedVideos.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[#121215] px-6 py-16 text-center ring-1 ring-white/[0.06]">
            <p className="text-base font-semibold text-white">
              {mode === 'saved' && savedSubTab === 'mine'
                ? 'Вы ещё не выкладывали видео с этого устройства'
                : mode === 'saved'
                  ? 'В сохранённых пока пусто'
                  : videos.length === 0
                    ? 'Пользователи ещё не выложили ни одного видео'
                    : 'Ничего не найдено'}
            </p>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#A1A1AA]">
              {mode === 'saved' && savedSubTab === 'mine'
                ? 'Загрузите вертикальный ролик и подпишите его своим ником — он сразу появится в общей ленте.'
                : mode === 'saved'
                  ? 'Нажимайте на значок закладки в ленте, чтобы вернуться к понравившимся кадрам позже.'
                  : videos.length === 0
                    ? 'Загрузите первый ролик без регистрации — просто укажите свой ник.'
                    : 'Попробуйте другой поисковый запрос или сбросьте выбранную тему.'}
            </p>
            {((mode === 'saved' && savedSubTab === 'mine') || videos.length === 0) && (
              <button
                type="button"
                onClick={onOpenUpload}
                className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-[#FE2C55] px-5 text-sm font-bold text-white hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Выложить видео
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {displayedVideos.map((video) => (
              <div
                key={video.id}
                className="group relative flex flex-col overflow-hidden rounded-2xl bg-[#141418] ring-1 ring-white/[0.07] transition-transform duration-200 hover:-translate-y-0.5"
              >
                <button
                  type="button"
                  onClick={() => onOpenVideo(video.id)}
                  className="relative aspect-[9/16] w-full overflow-hidden bg-[#0E0E11] text-left cursor-pointer"
                  style={{ backgroundColor: video.aspectColor }}
                >
                  {isSafeMediaUrl(video.posterUrl) && video.posterUrl ? (
                    <img
                      src={video.posterUrl}
                      alt={`Видео @${video.nickname}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : isSafeMediaUrl(video.videoUrl) ? (
                    <video
                      src={video.videoUrl}
                      muted
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                  ) : null}

                  {/* Scrim */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent p-3 pt-12">
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-white/90">
                      <span className="inline-flex items-center gap-1">
                        <Play className="h-3 w-3 fill-white" />
                        {formatCompactCount(video.viewsCount)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Heart className="h-3 w-3" />
                        {formatCompactCount(video.likesCount)}
                      </span>
                    </div>
                  </div>
                </button>

                {/* Card Footer */}
                <div className="flex items-start justify-between gap-2 p-3">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onSelectAuthor(video.nickname)}
                      className="block truncate text-xs font-bold text-white hover:text-[#FE2C55] transition-colors cursor-pointer"
                    >
                      @{video.nickname}
                    </button>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-[#A1A1AA]">
                      {video.caption || video.soundTitle}
                    </p>
                    <p className="mt-1 text-[10px] text-[#71717A]">
                      {formatRelativeTime(video.createdAt)}
                    </p>
                  </div>

                  {ownedIds.has(video.id) && (
                    <button
                      type="button"
                      onClick={() => onDeleteVideo(video.id)}
                      aria-label="Удалить это видео"
                      title="Удалить видео"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-red-950/60 hover:text-red-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
