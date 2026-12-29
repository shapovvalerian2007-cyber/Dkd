import React, { useState } from 'react';
import { Dices, Eye, Heart, Send, X } from 'lucide-react';
import type { VideoPost } from '../types';
import {
  formatCompactCount,
  formatRelativeTime,
  generateRandomNickname,
  getNicknameColor,
  getNicknameInitials,
  isValidNicknameInput,
} from '../utils/format';

interface CommentsPanelProps {
  video: VideoPost | null;
  defaultNickname: string;
  onChangeNickname: (nick: string) => void;
  onAddComment: (videoId: string, nickname: string, text: string) => Promise<void>;
  onSelectAuthor: (nickname: string) => void;
  onSelectTag: (tag: string) => void;
  mode: 'sidebar' | 'drawer';
  onClose?: () => void;
}

export const CommentsPanel: React.FC<CommentsPanelProps> = ({
  video,
  defaultNickname,
  onChangeNickname,
  onAddComment,
  onSelectAuthor,
  onSelectTag,
  mode,
  onClose,
}) => {
  const [nickname, setNickname] = useState(defaultNickname);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep synced when user updates their default nickname elsewhere
  React.useEffect(() => {
    if (defaultNickname && !nickname) {
      setNickname(defaultNickname);
    }
  }, [defaultNickname, nickname]);

  if (!video) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-[#A1A1AA]">
        Выберите видео в ленте, чтобы открыть комментарии
      </div>
    );
  }

  const authorColor = getNicknameColor(video.nickname);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanNick = nickname.trim().replace(/^@+/, '');
    const cleanText = text.trim();

    if (!isValidNicknameInput(cleanNick)) {
      setError('Укажите ник (2–28 символов: буквы, цифры, _, ., -).');
      return;
    }
    if (!cleanText) {
      setError('Напишите текст комментария.');
      return;
    }

    setSubmitting(true);
    try {
      onChangeNickname(cleanNick);
      await onAddComment(video.id, cleanNick, cleanText);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить комментарий');
    } finally {
      setSubmitting(false);
    }
  };

  const content = (
    <div className="flex h-full flex-col bg-[#111114] text-[#F4F4F6]">
      {/* Drawer drag handle on mobile */}
      {mode === 'drawer' && (
        <div className="flex justify-center pt-3 pb-1">
          <div className="h-1.5 w-10 rounded-full bg-white/15" />
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-white">
            Комментарии
          </h2>
          <span className="text-xs font-mono-tabular text-[#A1A1AA]">
            {video.comments.length}
          </span>
        </div>
        {mode === 'drawer' && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть комментарии"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#A1A1AA] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Author & Video Context (Desktop Sidebar) */}
      {mode === 'sidebar' && (
        <div className="border-b border-white/[0.07] px-5 py-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onSelectAuthor(video.nickname)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold cursor-pointer"
              style={{ backgroundColor: authorColor.bg, color: authorColor.text }}
            >
              {getNicknameInitials(video.nickname)}
            </button>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onSelectAuthor(video.nickname)}
                className="block truncate text-sm font-bold text-white hover:text-[#FE2C55] transition-colors cursor-pointer"
              >
                @{video.nickname}
              </button>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-[#A1A1AA]">
                <span>{formatRelativeTime(video.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono-tabular">
                  <Eye className="h-3.5 w-3.5" />
                  {formatCompactCount(video.viewsCount)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono-tabular">
                  <Heart className="h-3.5 w-3.5" />
                  {formatCompactCount(video.likesCount)}
                </span>
              </div>
            </div>
          </div>

          {video.caption && (
            <p className="mt-3 text-[13.5px] leading-relaxed text-[#E4E4E7]">
              {video.caption.split(/(#[\p{L}\p{N}_]{2,32})/gu).map((part, idx) =>
                part.startsWith('#') && part.length > 2 ? (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSelectTag(part.slice(1).toLowerCase())}
                    className="font-semibold text-white hover:text-[#FE2C55] transition-colors cursor-pointer"
                  >
                    {part}
                  </button>
                ) : (
                  <React.Fragment key={idx}>{part}</React.Fragment>
                )
              )}
            </p>
          )}
        </div>
      )}

      {/* Comments List */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {video.comments.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <p className="text-sm font-medium text-[#D4D4D8]">Пока нет комментариев</p>
            <p className="mt-1 text-xs text-[#71717A]">
              Подпишитесь своим ником внизу и напишите первый отзыв
            </p>
          </div>
        ) : (
          video.comments.map((comment) => {
            const cColor = getNicknameColor(comment.nickname);
            return (
              <div key={comment.id} className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => onSelectAuthor(comment.nickname)}
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold cursor-pointer"
                  style={{ backgroundColor: cColor.bg, color: cColor.text }}
                >
                  {getNicknameInitials(comment.nickname)}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => onSelectAuthor(comment.nickname)}
                      className="font-semibold text-[#E4E4E7] hover:text-[#FE2C55] transition-colors cursor-pointer"
                    >
                      @{comment.nickname}
                    </button>
                    <span className="text-[#71717A]">
                      {formatRelativeTime(comment.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-[#D4D4D8] break-words">
                    {comment.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Nickname-Signed Composer (Zero Account Needed) */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-white/[0.08] bg-[#0D0D10] p-4 space-y-2.5"
      >
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#71717A]">
              @
            </span>
            <input
              type="text"
              value={nickname}
              onChange={(e) => {
                setNickname(e.target.value);
                setError(null);
              }}
              placeholder="ваш_ник"
              maxLength={28}
              aria-label="Ваш ник для комментария"
              className="h-9 w-full rounded-lg bg-[#18181C] pl-7 pr-3 text-xs font-medium text-white placeholder-[#71717A] ring-1 ring-white/[0.08] focus:outline-none focus:ring-[#FE2C55]"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const rnd = generateRandomNickname();
              setNickname(rnd);
              setError(null);
            }}
            title="Придумать случайный ник"
            aria-label="Придумать случайный ник"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#18181C] text-[#A1A1AA] ring-1 ring-white/[0.08] hover:text-white transition-colors cursor-pointer"
          >
            <Dices className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            placeholder="Написать комментарий..."
            maxLength={300}
            aria-label="Текст комментария"
            className="h-11 flex-1 rounded-xl bg-[#18181C] px-3.5 text-sm text-white placeholder-[#71717A] ring-1 ring-white/[0.08] focus:outline-none focus:ring-[#FE2C55]"
          />
          <button
            type="submit"
            disabled={submitting || !text.trim()}
            aria-label="Отправить комментарий"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FE2C55] text-white transition-opacity hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>

        {error && <p className="text-xs text-[#FF6B81]">{error}</p>}
      </form>
    </div>
  );

  if (mode === 'sidebar') {
    return (
      <aside className="hidden xl:flex h-full w-[360px] shrink-0 flex-col border-l border-white/[0.07]">
        {content}
      </aside>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm xl:hidden"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="h-[74dvh] w-full max-w-lg overflow-hidden rounded-t-3xl border-t border-white/10 shadow-2xl"
      >
        {content}
      </div>
    </div>
  );
};
