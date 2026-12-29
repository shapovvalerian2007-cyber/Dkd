import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Dices,
  Film,
  Music2,
  RotateCcw,
  Square,
  Upload,
  X,
} from 'lucide-react';
import type { VideoPost } from '../types';
import { uploadVideo } from '../utils/api';
import {
  formatDuration,
  generateRandomNickname,
  isValidNicknameInput,
} from '../utils/format';

interface UploadModalProps {
  defaultNickname: string;
  onClose: () => void;
  onUploaded: (video: VideoPost, deleteToken: string, nickname: string) => void;
}

type CaptureMode = 'file' | 'camera';

export const UploadModal: React.FC<UploadModalProps> = ({
  defaultNickname,
  onClose,
  onUploaded,
}) => {
  const [mode, setMode] = useState<CaptureMode>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number>(0);

  const [nickname, setNickname] = useState(defaultNickname);
  const [caption, setCaption] = useState('');
  const [soundTitle, setSoundTitle] = useState('');

  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Camera recording states
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // Stop camera stream cleanly
  const stopCamera = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
    setIsRecording(false);
  };

  // Cleanup object URL and camera stream on unmount
  useEffect(() => {
    return () => {
      stopCamera();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Start camera when switching to camera tab without a recorded file
  useEffect(() => {
    if (mode !== 'camera' || selectedFile) {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Камера недоступна в этом браузере. Загрузите готовый видеофайл.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: 'user', aspectRatio: { ideal: 9 / 16 } },
        audio: true,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError(
            'Нет доступа к камере или микрофону. Разрешите доступ или загрузите файл.'
          );
        }
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [mode, selectedFile]);

  const applyVideoFile = (file: File) => {
    setError(null);
    const allowedTypes = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];
    const lowerName = file.name.toLowerCase();
    const hasValidExt =
      lowerName.endsWith('.mp4') ||
      lowerName.endsWith('.webm') ||
      lowerName.endsWith('.mov') ||
      lowerName.endsWith('.m4v');

    if (!allowedTypes.includes(file.type.toLowerCase()) && !hasValidExt) {
      setError('Пожалуйста, выберите видео в формате MP4, WebM или MOV.');
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      setError('Файл больше 60 МБ. Выберите более короткий ролик.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const nextUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(nextUrl);
  };

  const clearSelectedFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setDurationSec(0);
    setError(null);
  };

  const startRecording = () => {
    const stream = streamRef.current;
    if (!stream) return;
    setError(null);
    chunksRef.current = [];

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    const supportedMime =
      mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

    try {
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        const mime = recorder.mimeType.includes('mp4') ? 'video/mp4' : 'video/webm';
        const ext = mime === 'video/mp4' ? 'mp4' : 'webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size > 0) {
          const recordedFile = new File([blob], `camera_clip_${Date.now()}.${ext}`, {
            type: mime,
          });
          applyVideoFile(recordedFile);
        }
        setIsRecording(false);
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);

      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          if (prev >= 59) {
            recorder.stop();
            return 60;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setCameraError('Не удалось начать запись с камеры. Попробуйте загрузить видеофайл.');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedFile) {
      setError('Сначала выберите или запишите видео.');
      return;
    }

    const cleanNick = nickname.trim().replace(/^@+/, '').replace(/\s+/g, '_');
    if (!isValidNicknameInput(cleanNick)) {
      setError('Укажите ник от 2 до 28 символов (буквы, цифры, _, ., -).');
      return;
    }

    setUploading(true);
    setUploadProgress(5);
    try {
      const { video, deleteToken } = await uploadVideo(
        {
          file: selectedFile,
          nickname: cleanNick,
          caption: caption.trim(),
          soundTitle: soundTitle.trim(),
          durationSec: durationSec || recordSeconds || 10,
        },
        (pct) => setUploadProgress(pct)
      );
      onUploaded(video, deleteToken, cleanNick);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки видео');
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-6"
      onClick={() => {
        if (!uploading) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl bg-[#121215] ring-1 ring-white/10 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="text-base font-bold tracking-tight text-white">
              Выложить видео
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Без регистрации — просто подпишите ролик своим ником
            </p>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            aria-label="Закрыть окно публикации"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#A1A1AA] hover:bg-white/10 hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col gap-6 overflow-y-auto p-5 sm:flex-row sm:items-stretch"
        >
          {/* Left Column: 9:16 Video Picker / Camera / Preview */}
          <div className="flex flex-col items-center sm:w-[270px] shrink-0">
            {/* Segmented Mode Switch */}
            {!selectedFile && (
              <div className="mb-3 grid w-full grid-cols-2 gap-1 rounded-xl bg-[#09090B] p-1 ring-1 ring-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setMode('file')}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'file'
                      ? 'bg-[#1D1D22] text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Файл
                </button>
                <button
                  type="button"
                  onClick={() => setMode('camera')}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'camera'
                      ? 'bg-[#1D1D22] text-white'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  Камера
                </button>
              </div>
            )}

            {/* 9:16 Frame */}
            <div className="relative aspect-[9/16] w-full max-w-[260px] overflow-hidden rounded-2xl bg-[#09090B] ring-1 ring-white/10">
              {previewUrl ? (
                <>
                  <video
                    src={previewUrl}
                    controls
                    autoPlay
                    loop
                    playsInline
                    onLoadedMetadata={(e) => {
                      const el = e.currentTarget;
                      el.muted = false;
                      el.volume = 1;
                      const d = el.duration;
                      if (Number.isFinite(d) && d > 0) setDurationSec(d);
                      el.play().catch(() => {
                        el.muted = true;
                        el.play().catch(() => {});
                      });
                    }}
                    className="h-full w-full object-cover"
                  />
                  {!uploading && (
                    <button
                      type="button"
                      onClick={clearSelectedFile}
                      className="absolute right-2.5 top-2.5 flex items-center gap-1.5 rounded-lg bg-black/70 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-md hover:bg-black/90 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Заменить
                    </button>
                  )}
                </>
              ) : mode === 'file' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) applyVideoFile(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`flex h-full w-full cursor-pointer flex-col items-center justify-center p-6 text-center transition-colors ${
                    isDragging
                      ? 'bg-[#FE2C55]/15 ring-2 ring-inset ring-[#FE2C55]'
                      : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#18181C] text-[#F4F4F6] ring-1 ring-white/10">
                    <Film className="h-6 w-6" />
                  </div>
                  <p className="mt-4 text-sm font-semibold text-white">
                    Выберите вертикальное видео
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                    Перетащите файл сюда или нажмите, чтобы открыть галерею
                  </p>
                  <p className="mt-4 text-[11px] text-[#71717A]">
                    MP4, WebM, MOV · до 60 МБ
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) applyVideoFile(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>
              ) : (
                <div className="relative flex h-full w-full flex-col items-center justify-center bg-black">
                  <video
                    ref={liveVideoRef}
                    muted
                    playsInline
                    className="h-full w-full object-cover scale-x-[-1]"
                  />
                  {cameraError ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0D0D10] p-5 text-center">
                      <p className="text-xs leading-relaxed text-[#E4E4E7]">
                        {cameraError}
                      </p>
                      <button
                        type="button"
                        onClick={() => setMode('file')}
                        className="mt-4 rounded-xl bg-[#1F1F25] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A2A32] cursor-pointer"
                      >
                        Выбрать файл с устройства
                      </button>
                    </div>
                  ) : (
                    <div className="absolute inset-x-0 bottom-4 flex flex-col items-center gap-2.5">
                      {isRecording && (
                        <span className="rounded-md bg-black/70 px-2.5 py-1 text-xs font-mono-tabular font-semibold text-white backdrop-blur-sm">
                          {formatDuration(recordSeconds)} / 1:00
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={!cameraReady}
                        onClick={isRecording ? stopRecording : startRecording}
                        aria-label={isRecording ? 'Остановить запись' : 'Начать запись'}
                        className={`flex h-14 w-14 items-center justify-center rounded-full border-4 border-white transition-transform active:scale-95 disabled:opacity-40 cursor-pointer ${
                          isRecording ? 'bg-black/60' : 'bg-[#FE2C55]'
                        }`}
                      >
                        {isRecording ? (
                          <Square className="h-5 w-5 fill-[#FE2C55] text-[#FE2C55]" />
                        ) : (
                          <span className="h-4 w-4 rounded-full bg-white" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {selectedFile && (
              <p className="mt-2.5 text-xs font-mono-tabular text-[#A1A1AA]">
                {(selectedFile.size / (1024 * 1024)).toFixed(1)} МБ
                {durationSec > 0 ? ` · ${formatDuration(durationSec)}` : ''}
              </p>
            )}
          </div>

          {/* Right Column: Nickname Signature & Metadata */}
          <div className="flex flex-1 flex-col justify-between gap-5">
            <div className="space-y-4">
              {/* Nickname Input */}
              <div>
                <label
                  htmlFor="upload-nickname"
                  className="block text-xs font-semibold text-[#E4E4E7]"
                >
                  Подписать ником
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[#71717A]">
                      @
                    </span>
                    <input
                      id="upload-nickname"
                      type="text"
                      required
                      maxLength={28}
                      value={nickname}
                      onChange={(e) => {
                        setNickname(e.target.value);
                        setError(null);
                      }}
                      placeholder="например, max_kadr"
                      className="h-11 w-full rounded-xl bg-[#18181C] pl-8 pr-3.5 text-sm font-semibold text-white placeholder-[#71717A] ring-1 ring-white/10 focus:outline-none focus:ring-[#FE2C55]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNickname(generateRandomNickname());
                      setError(null);
                    }}
                    title="Сгенерировать случайный ник"
                    className="flex h-11 items-center gap-1.5 rounded-xl bg-[#18181C] px-3.5 text-xs font-medium text-[#D4D4D8] ring-1 ring-white/10 hover:bg-[#222228] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Dices className="h-4 w-4" />
                    <span className="hidden sm:inline">Случайный</span>
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-[#71717A]">
                  Буквы, цифры, «_», «.» или «-». Ник сохранится в браузере для следующих роликов.
                </p>
              </div>

              {/* Caption */}
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="upload-caption"
                    className="text-xs font-semibold text-[#E4E4E7]"
                  >
                    Описание и хештеги
                  </label>
                  <span className="text-[11px] font-mono-tabular text-[#71717A]">
                    {caption.length}/280
                  </span>
                </div>
                <textarea
                  id="upload-caption"
                  rows={4}
                  maxLength={280}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Расскажите о ролике и добавьте теги, например #город #вечер"
                  className="mt-1.5 w-full resize-none rounded-xl bg-[#18181C] p-3.5 text-sm leading-relaxed text-white placeholder-[#71717A] ring-1 ring-white/10 focus:outline-none focus:ring-[#FE2C55]"
                />
              </div>

              {/* Sound Label */}
              <div>
                <label
                  htmlFor="upload-sound"
                  className="block text-xs font-semibold text-[#E4E4E7]"
                >
                  Подпись звука (необязательно)
                </label>
                <div className="relative mt-1.5">
                  <Music2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                  <input
                    id="upload-sound"
                    type="text"
                    maxLength={80}
                    value={soundTitle}
                    onChange={(e) => setSoundTitle(e.target.value)}
                    placeholder={
                      nickname.trim()
                        ? `Оригинальный звук — @${nickname.trim().replace(/^@+/, '')}`
                        : 'Оригинальный звук'
                    }
                    className="h-11 w-full rounded-xl bg-[#18181C] pl-10 pr-3.5 text-sm text-white placeholder-[#71717A] ring-1 ring-white/10 focus:outline-none focus:ring-[#FE2C55]"
                  />
                </div>
              </div>
            </div>

            {/* Progress, Error, and Submit CTA */}
            <div className="space-y-3 pt-2">
              {error && (
                <p className="rounded-xl bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200 ring-1 ring-red-500/30">
                  {error}
                </p>
              )}

              {uploading && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#D4D4D8]">
                    <span>Загружаем ролик в ленту...</span>
                    <span className="font-mono-tabular">{uploadProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-[#FE2C55] transition-[width] duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={onClose}
                  className="h-11 rounded-xl px-4 text-sm font-medium text-[#A1A1AA] hover:bg-white/5 hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={uploading || !selectedFile}
                  className="h-11 flex-1 sm:flex-none sm:px-7 rounded-xl bg-[#FE2C55] text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  {uploading ? 'Публикация...' : 'Опубликовать'}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
