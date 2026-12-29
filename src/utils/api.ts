import type { AuthorSummary, VideoComment, VideoPost } from '../types';

export async function fetchVideos(params?: {
  sort?: 'new' | 'popular';
  author?: string;
  tag?: string;
  q?: string;
}): Promise<VideoPost[]> {
  const search = new URLSearchParams();
  if (params?.sort) search.set('sort', params.sort);
  if (params?.author) search.set('author', params.author);
  if (params?.tag) search.set('tag', params.tag);
  if (params?.q) search.set('q', params.q);
  const qs = search.toString();
  const res = await fetch(`/api/videos${qs ? `?${qs}` : ''}`);
  if (!res.ok) {
    throw new Error('Не удалось загрузить ленту видео');
  }
  const data = (await res.json()) as { videos: VideoPost[] };
  return data.videos;
}

export async function fetchAuthors(): Promise<AuthorSummary[]> {
  const res = await fetch('/api/authors');
  if (!res.ok) {
    throw new Error('Не удалось загрузить список авторов');
  }
  const data = (await res.json()) as { authors: AuthorSummary[] };
  return data.authors;
}

export function uploadVideo(
  payload: {
    file: File;
    nickname: string;
    caption: string;
    soundTitle: string;
    durationSec: number;
  },
  onProgress?: (percent: number) => void
): Promise<{ video: VideoPost; deleteToken: string }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('video', payload.file);
    formData.append('nickname', payload.nickname);
    formData.append('caption', payload.caption);
    formData.append('soundTitle', payload.soundTitle);
    formData.append('durationSec', String(payload.durationSec));

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/videos');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          video?: VideoPost;
          deleteToken?: string;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.video && parsed.deleteToken) {
          onProgress?.(100);
          resolve({ video: parsed.video, deleteToken: parsed.deleteToken });
        } else {
          reject(new Error(parsed.error || 'Не удалось опубликовать видео'));
        }
      } catch {
        reject(new Error('Ошибка ответа сервера при загрузке видео'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Потеряно соединение при загрузке видео'));
    };

    xhr.send(formData);
  });
}

export async function toggleLikeVideo(
  videoId: string,
  action: 'like' | 'unlike'
): Promise<number> {
  const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/like`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  if (!res.ok) {
    throw new Error('Не удалось обновить лайк');
  }
  const data = (await res.json()) as { likesCount: number };
  return data.likesCount;
}

export async function recordVideoView(videoId: string): Promise<number | null> {
  try {
    const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/view`, {
      method: 'POST',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { viewsCount: number };
    return data.viewsCount;
  } catch {
    return null;
  }
}

export async function postComment(
  videoId: string,
  nickname: string,
  text: string
): Promise<VideoComment> {
  const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname, text }),
  });
  const data = (await res.json()) as { comment?: VideoComment; error?: string };
  if (!res.ok || !data.comment) {
    throw new Error(data.error || 'Не удалось отправить комментарий');
  }
  return data.comment;
}

export async function deleteUploadedVideo(
  videoId: string,
  deleteToken: string
): Promise<void> {
  const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}`, {
    method: 'DELETE',
    headers: { 'x-delete-token': deleteToken },
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Не удалось удалить видео');
  }
}
