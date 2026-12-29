import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Heart,
  MessageCircle,
  Music2,
  Pause,
  Play,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { VideoPost } from '../types';
import {
  formatCompactCount,
  formatDuration,
  formatRelativeTime,
  getNicknameColor,
  getNicknameInitials,
  isSafeMediaUrl,
} from '../utils/format';

interface HeartBurst {
  id: number;
  x: number;
  y: number;
}

interface VideoSlideProps {
  video: VideoPost;
  isActive: boolean;
  isMuted: boolean;
  isLiked: boolean;
  isSaved: boolean;
  canDelete: boolean;
  autoMuted: boolean;
  onToggleMute: () => void;
  onAutoplayMuted: () => void;
  onUnlockAutoMute: () => void;
  onToggleLike: (videoId: string, forceLike?: boolean) => void;
  onToggleSave: (videoId: string) => void;
  onOpenComments: (videoId: string) => void;
  onShare: (video: VideoPost) => void;
  onSelectAuthor: (nickname: string) => void;
  onSelectTag: (tag: string) => void;
  onDelete?: (videoId: string) => void;
  onViewed?: (videoId: string) => void;
}

export const VideoSlide: React.FC<VideoSlideProps> = ({
  video,
  isActive,
  isMuted,
  isLiked,
  isSaved,
  canDelete,
  autoMuted,
  onToggleMute,
  onAutoplayMuted,
  onUnlockAutoMute,
  onToggleLike,
  onToggleSave,
  onOpenComments,
  onShare,
  onSelectAuthor,
  onSelectTag,
  onDelete,
  onViewed,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);
  const viewedRef = useRef<boolean>(false);
  const isMutedRef = useRef<boolean>(isMuted);
  isMutedRef.current = isMuted;
  const autoMutedRef = useRef<boolean>(autoMuted);
  autoMutedRef.current = autoMuted;

  const [isPlaying, setIsPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationSec || 0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [hearts, setHearts] = useState<HeartBurst[]>([]);
  const [expandedCaption, setExpandedCaption] = useState(false);
  const [playOverlayIcon, setPlayOverlayIcon] = useState<'play' | 'pause' | null>(null);

  // Sync playback when slide becomes active or inactive
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    if (isActive) {
      setUserPaused(false);
      el.muted = isMutedRef.current;
      el.volume = 1;
      const playPromise = el.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsPlaying(true);
            if (!viewedRef.current) {
              viewedRef.current = true;
              onViewed?.(video.id);
            }
          })
          .catch(() => {
            // Browser blocked unmuted autoplay — fall back to muted play and sync state
            el.muted = true;
            onAutoplayMuted();
            el.play()
              .then(() => {
                setIsPlaying(true);
                if (!viewedRef.current) {
                  viewedRef.current = true;
                  onViewed?.(video.id);
                }
              })
              .catch(() => setIsPlaying(false));
          });
      }
    } else {
      el.pause();
      el.currentTime = 0;
      setIsPlaying(false);
      setCurrentTime(0);
    }
  }, [isActive, video.id, onViewed, onAutoplayMuted]);

  // Keep muted state synced without restarting playback
  useEffect(() => {
    const el = videoRef.current;
    if (el) {
      el.muted = isMuted;
      if (!isMuted) {
        el.volume = 1;
      }
    }
  }, [isMuted]);

  // Spacebar play/pause when active
  useEffect(() => {
    if (!isActive) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const flashOverlay = useCallback((icon: 'play' | 'pause') => {
    setPlayOverlayIcon(icon);
    window.setTimeout(() => {
      setPlayOverlayIcon((prev) => (prev === icon ? null : prev));
    }, 520);
  }, []);

  const togglePlayPause = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (autoMutedRef.current) {
      el.muted = false;
      el.volume = 1;
      onUnlockAutoMute();
      if (el.paused) {
        setUserPaused(false);
        el.play().then(() => setIsPlaying(true)).catch(() => {});
      }
      return;
    }
    if (el.paused) {
      setUserPaused(false);
      el.muted = isMutedRef.current;
      el.volume = 1;
      el.play()
        .then(() => {
          setIsPlaying(true);
          flashOverlay('play');
        })
        .catch(() => {});
    } else {
      setUserPaused(true);
      el.pause();
      setIsPlaying(false);
      flashOverlay('pause');
    }
  }, [flashOverlay, onUnlockAutoMute]);

  const handleVideoSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = videoRef.current;
    const now = Date.now();
    if (el && autoMutedRef.current) {
      el.muted = false;
      el.volume = 1;
      onUnlockAutoMute();
      if (el.paused) {
        setUserPaused(false);
        el.play().then(() => setIsPlaying(true)).catch(() => {});
      }
      lastTapRef.current = now;
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (now - lastTapRef.current < 270) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = 0;
      const burstId = now + Math.random();
      setHearts((prev) => [...prev, { id: burstId, x, y }]);
      window.setTimeout(() => {
        setHearts((prev) => prev.filter((h) => h.id !== burstId));
      }, 760);
      if (!isLiked) {
        onToggleLike(video.id, true);
      }
      return;
    }

    lastTapRef.current = now;
    tapTimerRef.current = window.setTimeout(() => {
      togglePlayPause();
      tapTimerRef.current = null;
    }, 240);
  };

  const seekToClientX = useCallback(
    (clientX: number) => {
      const bar = progressBarRef.current;
      const el = videoRef.current;
      if (!bar || !el || !duration) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      el.currentTime = ratio * duration;
      setCurrentTime(ratio * duration);
    },
    [duration]
  );

  const handleProgressPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    seekToClientX(e.clientX);
  };

  const handleProgressPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    e.stopPropagation();
    seekToClientX(e.clientX);
  };

  const handleProgressPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    e.stopPropagation();
    setIsScrubbing(false);
  };

  const avatarColor = getNicknameColor(video.nickname);
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const renderCaptionTokens = (text: string) => {
    const parts = text.split(/(#[\p{L}\p{N}_]{2,32})/gu);
    return parts.map((part, idx) => {
      if (part.startsWith('#') && part.length > 2) {
        const tag = part.slice(1).toLowerCase();
        return (
          <button
            key={`${tag}-${idx}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectTag(tag);
            }}
            className="font-semibold text-white/95 hover:text-[#FE2C55] transition-colors cursor-pointer"
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  return (
    <div className="relative flex h-full w-full items-center justify-center lg:px-6 lg:py-4">
      <div className="relative flex h-full w-full items-center justify-center lg:w-auto lg:gap-4">
        {/* 9:16 Vertical Video Frame */}
        <div
          className="relative h-full w-full overflow-hidden bg-[#121215] lg:aspect-[9/16] lg:h-[calc(100dvh-32px)] lg:max-h-[860px] lg:w-auto lg:rounded-2xl lg:ring-1 lg:ring-white/10 lg:shadow-2xl"
          style={{ backgroundColor: video.aspectColor || '#121215' }}
        >
          <video
            ref={videoRef}
            src={isSafeMediaUrl(video.videoUrl) ? video.videoUrl : undefined}
            poster={isSafeMediaUrl(video.posterUrl) ? video.posterUrl ?? undefined : undefined}
            playsInline
            loop
            muted={isMuted}
            preload={isActive ? 'auto' : 'metadata'}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onTimeUpdate={(e) => {
              if (!isScrubbing) {
                setCurrentTime(e.currentTarget.currentTime);
              }
            }}
            className="h-full w-full object-cover select-none"
          />

          {/* Interactive Tap / Double-Tap Surface */}
          <div
            role="button"
            tabIndex={0}
            aria-label={isPlaying ? 'Поставить на паузу' : 'Воспроизвести видео'}
            onClick={handleVideoSurfaceClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter') togglePlayPause();
            }}
            className="absolute inset-0 z-10 cursor-pointer focus:outline-none"
          />

          {/* Double-Tap Heart Bursts */}
          {hearts.map((h) => (
            <div
              key={h.id}
              className="pointer-events-none absolute z-20 animate-heart-burst"
              style={{ left: h.x, top: h.y }}
            >
              <Heart className="h-20 w-20 fill-[#FE2C55] text-[#FE2C55] drop-shadow-[0_6px_18px_rgba(254,44,85,0.5)]" />
            </div>
          ))}

          {/* Paused / Tap Indicator */}
          {(userPaused || playOverlayIcon) && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/45 backdrop-blur-md text-white transition-opacity">
                {userPaused || playOverlayIcon === 'pause' ? (
                  <Play className="h-7 w-7 fill-white translate-x-0.5" />
                ) : (
                  <Pause className="h-7 w-7 fill-white" />
                )}
              </div>
            </div>
          )}

          {/* Top-right Sound Toggle inside video frame (synchronously unlocks audio on tap) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const el = videoRef.current;
              const nextMuted = !isMuted;
              if (el) {
                el.muted = nextMuted;
                if (!nextMuted) {
                  el.volume = 1;
                  el.play().catch(() => {});
                }
              }
              onToggleMute();
            }}
            aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
            className={`absolute right-3 top-14 lg:top-3 z-30 flex h-11 items-center justify-center gap-2 rounded-xl bg-black/55 text-white ring-1 ring-white/15 backdrop-blur-md transition-colors hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-[#FE2C55] cursor-pointer ${
              isMuted ? 'px-3.5' : 'w-11'
            }`}
          >
            {isMuted ? (
              <>
                <VolumeX className="h-4.5 w-4.5 shrink-0" />
                <span className="text-xs font-semibold whitespace-nowrap">
                  Включить звук
                </span>
              </>
            ) : (
              <Volume2 className="h-5 w-5" />
            )}
          </button>

          {/* Bottom Scrim & Metadata Overlay */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-4 pt-20 pb-20 lg:pb-6">
            <div className="pointer-events-auto max-w-[calc(100%-64px)] lg:max-w-full">
              {/* Nickname Signature + Relative Timestamp */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectAuthor(video.nickname);
                  }}
                  className="text-[15px] font-bold tracking-tight text-white hover:underline focus-visible:outline-2 focus-visible:outline-[#FE2C55] cursor-pointer"
                >
                  @{video.nickname}
                </button>
                <span className="text-xs text-white/60" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs text-white/70">
                  {formatRelativeTime(video.createdAt)}
                </span>
              </div>

              {/* Caption */}
              {video.caption && (
                <p
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedCaption((prev) => !prev);
                  }}
                  className={`mt-1.5 text-[14px] leading-snug text-white/90 cursor-pointer ${
                    expandedCaption ? '' : 'line-clamp-2'
                  }`}
                >
                  {renderCaptionTokens(video.caption)}
                </p>
              )}

              {/* Sound Line */}
              <div className="mt-2.5 flex items-center gap-2 text-xs text-white/75">
                <Music2 className="h-3.5 w-3.5 shrink-0 text-white/80" />
                <span className="truncate">{video.soundTitle}</span>
              </div>
            </div>
          </div>

          {/* Mobile Overlaid Right Action Rail (hidden on lg where rail sits beside frame) */}
          <div className="absolute right-2.5 bottom-22 z-30 flex flex-col items-center gap-3.5 lg:hidden">
            <ActionRailButtons
              video={video}
              avatarColor={avatarColor}
              isLiked={isLiked}
              isSaved={isSaved}
              canDelete={canDelete}
              isPlaying={isPlaying}
              onSelectAuthor={onSelectAuthor}
              onToggleLike={onToggleLike}
              onOpenComments={onOpenComments}
              onToggleSave={onToggleSave}
              onShare={onShare}
              onDelete={onDelete}
              overlayStyle
            />
          </div>

          {/* Interactive Scrubbable Progress Bar */}
          <div
            ref={progressBarRef}
            onPointerDown={handleProgressPointerDown}
            onPointerMove={handleProgressPointerMove}
            onPointerUp={handleProgressPointerUp}
            onClick={(e) => e.stopPropagation()}
            className="group absolute inset-x-0 bottom-[60px] lg:bottom-0 z-30 flex h-6 cursor-pointer items-end px-0 touch-none"
          >
            {isScrubbing && (
              <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-mono-tabular text-white backdrop-blur-sm">
                {formatDuration(currentTime)} / {formatDuration(duration)}
              </div>
            )}
            <div className="h-[3px] w-full bg-white/25 transition-all group-hover:h-[5px]">
              <div
                className="h-full bg-[#FE2C55] transition-[width] duration-75"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Desktop Side Action Rail (cleanly outside the video frame) */}
        <div className="hidden lg:flex flex-col items-center justify-end self-end pb-4 gap-4">
          <ActionRailButtons
            video={video}
            avatarColor={avatarColor}
            isLiked={isLiked}
            isSaved={isSaved}
            canDelete={canDelete}
            isPlaying={isPlaying}
            onSelectAuthor={onSelectAuthor}
            onToggleLike={onToggleLike}
            onOpenComments={onOpenComments}
            onToggleSave={onToggleSave}
            onShare={onShare}
            onDelete={onDelete}
            overlayStyle={false}
          />
        </div>
      </div>
    </div>
  );
};

interface ActionRailButtonsProps {
  video: VideoPost;
  avatarColor: { bg: string; text: string };
  isLiked: boolean;
  isSaved: boolean;
  canDelete: boolean;
  isPlaying: boolean;
  overlayStyle: boolean;
  onSelectAuthor: (nickname: string) => void;
  onToggleLike: (videoId: string) => void;
  onOpenComments: (videoId: string) => void;
  onToggleSave: (videoId: string) => void;
  onShare: (video: VideoPost) => void;
  onDelete?: (videoId: string) => void;
}

const ActionRailButtons: React.FC<ActionRailButtonsProps> = ({
  video,
  avatarColor,
  isLiked,
  isSaved,
  canDelete,
  isPlaying,
  overlayStyle,
  onSelectAuthor,
  onToggleLike,
  onOpenComments,
  onToggleSave,
  onShare,
  onDelete,
}) => {
  const btnBg = overlayStyle
    ? 'bg-black/35 backdrop-blur-md text-white hover:bg-black/55'
    : 'bg-[#18181C] text-[#F4F4F6] hover:bg-[#24242A] ring-1 ring-white/5';

  return (
    <>
      {/* Nickname Monogram Avatar */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelectAuthor(video.nickname);
        }}
        title={`Все видео @${video.nickname}`}
        className="flex h-12 w-12 items-center justify-center rounded-full text-sm font-bold ring-2 ring-white/80 transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-[#FE2C55] cursor-pointer"
        style={{ backgroundColor: avatarColor.bg, color: avatarColor.text }}
      >
        {getNicknameInitials(video.nickname)}
      </button>

      {/* Like */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleLike(video.id);
          }}
          aria-label={isLiked ? 'Убрать лайк' : 'Поставить лайк'}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform active:scale-90 cursor-pointer ${btnBg}`}
        >
          <Heart
            className={`h-6 w-6 transition-colors ${
              isLiked ? 'fill-[#FE2C55] text-[#FE2C55]' : 'text-white'
            }`}
          />
        </button>
        <span className="text-xs font-medium font-mono-tabular text-white/90 drop-shadow-sm">
          {formatCompactCount(video.likesCount)}
        </span>
      </div>

      {/* Comments */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenComments(video.id);
          }}
          aria-label="Комментарии"
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform active:scale-90 cursor-pointer ${btnBg}`}
        >
          <MessageCircle className="h-6 w-6" />
        </button>
        <span className="text-xs font-medium font-mono-tabular text-white/90 drop-shadow-sm">
          {formatCompactCount(video.comments.length)}
        </span>
      </div>

      {/* Bookmark / Save */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSave(video.id);
          }}
          aria-label={isSaved ? 'Убрать из сохранённых' : 'Сохранить видео'}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform active:scale-90 cursor-pointer ${btnBg}`}
        >
          <Bookmark
            className={`h-5 w-5 transition-colors ${
              isSaved ? 'fill-[#F5B041] text-[#F5B041]' : 'text-white'
            }`}
          />
        </button>
        <span className="text-[11px] text-white/75 drop-shadow-sm">
          {isSaved ? 'В списке' : 'Сохр.'}
        </span>
      </div>

      {/* Share */}
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onShare(video);
          }}
          aria-label="Скопировать ссылку на видео"
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-transform active:scale-90 cursor-pointer ${btnBg}`}
        >
          <Share2 className="h-5 w-5" />
        </button>
        <span className="text-[11px] text-white/75 drop-shadow-sm">Ссылка</span>
      </div>

      {/* Delete Own Upload */}
      {canDelete && onDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(video.id);
          }}
          aria-label="Удалить моё видео"
          title="Удалить видео"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-red-950/70 text-red-300 ring-1 ring-red-500/30 transition-colors hover:bg-red-900/80 cursor-pointer"
        >
          <Trash2 className="h-4.5 w-4.5" />
        </button>
      )}

      {/* Subtle Spinning Vinyl Indicator */}
      <div
        aria-hidden="true"
        className={`mt-1 flex h-10 w-10 items-center justify-center rounded-full border-[5px] border-[#1F1F24] bg-[#09090B] shadow-md ${
          isPlaying ? 'animate-disc-spin' : ''
        }`}
      >
        <div
          className="h-3.5 w-3.5 rounded-full"
          style={{ backgroundColor: avatarColor.text }}
        />
      </div>
    </>
  );
};
