import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import type { AuthorSummary, VideoComment, VideoPost } from './src/types.ts';

interface StoredVideoPost extends VideoPost {
  deleteTokenHash?: string;
  uploadFilename?: string;
}

interface DatabaseSchema {
  videos: StoredVideoPost[];
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'db.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.mp4',
};

const EXT_TO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

const SAFE_MEDIA_FILENAME = /^[a-zA-Z0-9_-]+\.(mp4|webm|mov)$/;
const SAFE_VIDEO_ID = /^vid_[a-f0-9]{16}$/;
const SAFE_HEX_48 = /^[a-f0-9]{48}$/i;
const SAFE_HEX_64 = /^[a-f0-9]{64}$/i;
const VALID_NICKNAME_REGEX = /^[\p{L}\p{N}_.-]{2,28}$/u;

const MAX_STORED_VIDEOS = 500;
const MAX_COMMENTS_PER_VIDEO = 500;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function stripUnsafeControlChars(input: string): string {
  // Remove ASCII control characters (except \n/\t) and Unicode BiDi overrides
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
}

function normalizeNickname(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = stripUnsafeControlChars(raw)
    .trim()
    .replace(/^@+/, '')
    .replace(/\s+/g, '_');
  if (!VALID_NICKNAME_REGEX.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[\p{L}\p{N}_]{2,32}/gu) ?? [];
  const unique = new Set<string>();
  for (const tag of matches) {
    unique.add(tag.slice(1).toLowerCase());
    if (unique.size >= 8) break;
  }
  return Array.from(unique);
}

function verifyVideoMagicBytes(filePath: string, ext: string): boolean {
  let fd: number | null = null;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 64) {
      return false;
    }
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, header, 0, 16, 0);
    if (bytesRead < 12) return false;

    if (ext === '.webm') {
      // EBML header magic: 1A 45 DF A3
      return (
        header[0] === 0x1a &&
        header[1] === 0x45 &&
        header[2] === 0xdf &&
        header[3] === 0xa3
      );
    }

    if (ext === '.mp4' || ext === '.mov') {
      // ISO Base Media / QuickTime box atom at offset 4..7
      const boxType = header.toString('ascii', 4, 8);
      return (
        boxType === 'ftyp' ||
        boxType === 'moov' ||
        boxType === 'mdat' ||
        boxType === 'wide' ||
        boxType === 'free'
      );
    }

    return false;
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
  }
}

function loadDatabase(): DatabaseSchema {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && Array.isArray(parsed.videos)) {
        const userVideos = parsed.videos.filter(
          (v) => !(v as StoredVideoPost & { isSeed?: boolean }).isSeed
        );
        if (userVideos.length !== parsed.videos.length) {
          const cleaned: DatabaseSchema = { videos: userVideos };
          saveDatabase(cleaned);
          return cleaned;
        }
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to read db.json, initializing empty database:', err);
  }
  const emptyDb: DatabaseSchema = { videos: [] };
  saveDatabase(emptyDb);
  return emptyDb;
}

function saveDatabase(db: DatabaseSchema): void {
  const tempPath = `${DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempPath, DB_PATH);
}

function toPublicVideo(post: StoredVideoPost): VideoPost {
  const { deleteTokenHash: _hiddenHash, uploadFilename: _hiddenFile, ...publicPost } = post;
  return publicPost;
}

// Simple sliding-window in-memory rate limiter per IP + route bucket
function createRateLimiter(options: { windowMs: number; max: number; message: string }) {
  const buckets = new Map<string, number[]>();
  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const valid = timestamps.filter((t) => t > cutoff);
      if (valid.length === 0) buckets.delete(key);
      else buckets.set(key, valid);
    }
  }, Math.max(options.windowMs, 60_000));
  cleanupInterval.unref();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (buckets.get(clientIp) ?? []).filter((t) => t > cutoff);
    if (recent.length >= options.max) {
      res.status(429).json({ error: options.message });
      return;
    }
    recent.push(now);
    buckets.set(clientIp, recent);
    next();
  };
}

const dbState = loadDatabase();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const extFromMime = ALLOWED_MIME_TO_EXT[file.mimetype.toLowerCase()];
    const rawExt = path.extname(file.originalname).toLowerCase();
    const safeExt =
      extFromMime ??
      (rawExt === '.mp4' || rawExt === '.webm' || rawExt === '.mov' ? rawExt : '.mp4');
    const uniqueName = `vid_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${safeExt}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 60 * 1024 * 1024, // 60 MB
    files: 1,
    fields: 10,
    fieldSize: 4096, // 4 KB max per text field
  },
  fileFilter: (_req, file, cb) => {
    const mime = file.mimetype.toLowerCase();
    const ext = path.extname(file.originalname).toLowerCase();
    const isAllowedMime = Boolean(ALLOWED_MIME_TO_EXT[mime]);
    const isAllowedExt =
      ext === '.mp4' || ext === '.webm' || ext === '.mov' || ext === '.m4v' || ext === '';
    if (isAllowedMime && isAllowedExt) {
      cb(null, true);
    } else {
      cb(new Error('Поддерживаются только видеофайлы MP4, WebM и MOV.'));
    }
  },
});

const ASPECT_PALETTE = ['#231C1E', '#1B2228', '#221E19', '#1A2421', '#261B20', '#1E1E24'];

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers compatible with iframe preview & Vite dev server
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'geolocation=(), payment=(), usb=(), camera=(self), microphone=(self)'
    );
    res.setHeader(
      'Content-Security-Policy',
      "object-src 'none'; base-uri 'self'; form-action 'self';"
    );
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    }
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  const uploadLimiter = createRateLimiter({
    windowMs: 10 * 60_000,
    max: 12,
    message: 'Слишком много загрузок подряд. Подождите несколько минут.',
  });
  const commentLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    message: 'Слишком частая отправка комментариев. Подождите немного.',
  });
  const reactionLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 90,
    message: 'Слишком много запросов. Повторите чуть позже.',
  });
  const deleteLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 15,
    message: 'Слишком много попыток удаления. Подождите минуту.',
  });

  // Stream user-uploaded videos with full HTTP Range (206) support
  app.get('/api/media/uploads/:filename', (req, res) => {
    const { filename } = req.params;
    if (!SAFE_MEDIA_FILENAME.test(filename)) {
      res.status(400).json({ error: 'Некорректное имя файла' });
      return;
    }

    const resolvedPath = path.resolve(UPLOADS_DIR, filename);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).json({ error: 'Доступ запрещён' });
      return;
    }

    if (!fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Файл не найден' });
      return;
    }

    const stat = fs.statSync(resolvedPath);
    if (!stat.isFile()) {
      res.status(404).json({ error: 'Файл не найден' });
      return;
    }
    const fileSize = stat.size;
    const ext = path.extname(filename).toLowerCase();
    const contentType = EXT_TO_MIME[ext] ?? 'video/mp4';
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const streamFile = (start?: number, end?: number) => {
      const stream =
        start !== undefined && end !== undefined
          ? fs.createReadStream(resolvedPath, { start, end })
          : fs.createReadStream(resolvedPath);

      res.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).json({ error: 'Ошибка чтения медиафайла' });
        } else if (!res.writableEnded) {
          res.end();
        }
      });
      stream.pipe(res);
    };

    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = Number.parseInt(match[1], 10);
      const end = match[2]
        ? Math.min(Number.parseInt(match[2], 10), fileSize - 1)
        : fileSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      });
      streamFile(start, end);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
      });
      streamFile();
    }
  });

  // List videos with optional filtering and sorting
  app.get('/api/videos', (req, res) => {
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'new';
    const author =
      typeof req.query.author === 'string'
        ? req.query.author.trim().slice(0, 40).replace(/^@+/, '').toLowerCase()
        : '';
    const tag =
      typeof req.query.tag === 'string'
        ? req.query.tag.trim().slice(0, 40).replace(/^#+/, '').toLowerCase()
        : '';
    const query =
      typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100).toLowerCase() : '';

    let list = dbState.videos.slice();

    if (author) {
      list = list.filter((v) => v.nickname.toLowerCase() === author);
    }
    if (tag) {
      list = list.filter((v) => v.tags.some((t) => t.toLowerCase() === tag));
    }
    if (query) {
      list = list.filter(
        (v) =>
          v.nickname.toLowerCase().includes(query) ||
          v.caption.toLowerCase().includes(query) ||
          v.soundTitle.toLowerCase().includes(query) ||
          v.tags.some((t) => t.toLowerCase().includes(query))
      );
    }

    if (sort === 'popular') {
      list.sort((a, b) => b.likesCount - a.likesCount || b.viewsCount - a.viewsCount);
    } else {
      list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    }

    res.json({ videos: list.map(toPublicVideo) });
  });

  // List unique authors (nicknames) aggregated from uploaded videos
  app.get('/api/authors', (_req, res) => {
    const map = new Map<string, AuthorSummary>();
    const sorted = dbState.videos
      .slice()
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    for (const v of sorted) {
      const key = v.nickname.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.videosCount += 1;
        existing.totalLikes += v.likesCount;
        existing.totalViews += v.viewsCount;
      } else {
        map.set(key, {
          nickname: v.nickname,
          videosCount: 1,
          totalLikes: v.likesCount,
          totalViews: v.viewsCount,
          latestPosterUrl: v.posterUrl,
          latestVideoUrl: v.videoUrl,
          aspectColor: v.aspectColor,
        });
      }
    }
    const authors = Array.from(map.values()).sort((a, b) => b.totalLikes - a.totalLikes);
    res.json({ authors });
  });

  // Upload a new vertical video signed with just a nickname (no account)
  app.post('/api/videos', uploadLimiter, (req, res) => {
    if (dbState.videos.length >= MAX_STORED_VIDEOS) {
      res.status(429).json({ error: 'Достигнут лимит хранилища видео.' });
      return;
    }

    upload.single('video')(req, res, (err) => {
      if (err) {
        const message =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'Файл слишком большой. Максимальный размер — 60 МБ.'
            : err instanceof Error
              ? err.message
              : 'Не удалось загрузить видео.';
        res.status(400).json({ error: message });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Выберите или запишите вертикальное видео.' });
        return;
      }

      const resolvedUploadedPath = path.resolve(UPLOADS_DIR, file.filename);
      const cleanupFile = () => {
        if (
          resolvedUploadedPath.startsWith(UPLOADS_DIR + path.sep) &&
          fs.existsSync(resolvedUploadedPath)
        ) {
          fs.unlinkSync(resolvedUploadedPath);
        }
      };

      const fileExt = path.extname(file.filename).toLowerCase();
      if (!verifyVideoMagicBytes(resolvedUploadedPath, fileExt)) {
        cleanupFile();
        res.status(400).json({
          error: 'Файл не является корректным видео (MP4, WebM или MOV).',
        });
        return;
      }

      const nickname = normalizeNickname(req.body?.nickname);
      if (!nickname) {
        cleanupFile();
        res.status(400).json({
          error: 'Укажите ник от 2 до 28 символов (буквы, цифры, _, ., -).',
        });
        return;
      }

      const captionRaw =
        typeof req.body?.caption === 'string'
          ? stripUnsafeControlChars(req.body.caption).trim()
          : '';
      if (captionRaw.length > 280) {
        cleanupFile();
        res.status(400).json({ error: 'Описание должно быть не длиннее 280 символов.' });
        return;
      }

      const soundRaw =
        typeof req.body?.soundTitle === 'string'
          ? stripUnsafeControlChars(req.body.soundTitle).trim().slice(0, 80)
          : '';
      const durationParsed = Number(req.body?.durationSec);
      const durationSec =
        Number.isFinite(durationParsed) && durationParsed > 0 && durationParsed <= 600
          ? Math.round(durationParsed * 10) / 10
          : 15;

      const deleteToken = crypto.randomBytes(24).toString('hex');
      const id = `vid_${crypto.randomBytes(8).toString('hex')}`;
      const newPost: StoredVideoPost = {
        id,
        nickname,
        caption: captionRaw,
        tags: extractHashtags(captionRaw),
        soundTitle: soundRaw || `Оригинальный звук — @${nickname}`,
        videoUrl: `/api/media/uploads/${file.filename}`,
        posterUrl: null,
        aspectColor: ASPECT_PALETTE[Math.floor(Math.random() * ASPECT_PALETTE.length)],
        durationSec,
        likesCount: 0,
        viewsCount: 1,
        comments: [],
        createdAt: new Date().toISOString(),
        deleteTokenHash: hashToken(deleteToken),
        uploadFilename: file.filename,
      };

      dbState.videos.unshift(newPost);
      saveDatabase(dbState);

      res.status(201).json({
        video: toPublicVideo(newPost),
        deleteToken,
      });
    });
  });

  // Like / unlike a video
  app.post('/api/videos/:id/like', reactionLimiter, (req, res) => {
    if (!SAFE_VIDEO_ID.test(req.params.id)) {
      res.status(400).json({ error: 'Некорректный идентификатор видео' });
      return;
    }
    const post = dbState.videos.find((v) => v.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Видео не найдено' });
      return;
    }
    const action = req.body?.action;
    if (action !== 'like' && action !== 'unlike') {
      res.status(400).json({ error: 'Некорректное действие' });
      return;
    }
    if (action === 'like') {
      post.likesCount += 1;
    } else {
      post.likesCount = Math.max(0, post.likesCount - 1);
    }
    saveDatabase(dbState);
    res.json({ likesCount: post.likesCount });
  });

  // Increment view counter
  app.post('/api/videos/:id/view', reactionLimiter, (req, res) => {
    if (!SAFE_VIDEO_ID.test(req.params.id)) {
      res.status(400).json({ error: 'Некорректный идентификатор видео' });
      return;
    }
    const post = dbState.videos.find((v) => v.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Видео не найдено' });
      return;
    }
    post.viewsCount += 1;
    saveDatabase(dbState);
    res.json({ viewsCount: post.viewsCount });
  });

  // Add a comment signed with a nickname (no account required)
  app.post('/api/videos/:id/comments', commentLimiter, (req, res) => {
    if (!SAFE_VIDEO_ID.test(req.params.id)) {
      res.status(400).json({ error: 'Некорректный идентификатор видео' });
      return;
    }
    const post = dbState.videos.find((v) => v.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Видео не найдено' });
      return;
    }

    if (post.comments.length >= MAX_COMMENTS_PER_VIDEO) {
      res.status(429).json({ error: 'Достигнут лимит комментариев под этим видео.' });
      return;
    }

    const nickname = normalizeNickname(req.body?.nickname);
    if (!nickname) {
      res.status(400).json({ error: 'Укажите ник (2–28 символов: буквы, цифры, _, ., -).' });
      return;
    }

    const text =
      typeof req.body?.text === 'string'
        ? stripUnsafeControlChars(req.body.text).trim()
        : '';
    if (text.length === 0 || text.length > 300) {
      res.status(400).json({ error: 'Комментарий должен содержать от 1 до 300 символов.' });
      return;
    }

    const comment: VideoComment = {
      id: `cmt_${crypto.randomBytes(6).toString('hex')}`,
      nickname,
      text,
      createdAt: new Date().toISOString(),
    };

    post.comments.push(comment);
    saveDatabase(dbState);
    res.status(201).json({ comment });
  });

  // Delete an uploaded video using the creator's local deleteToken
  app.delete('/api/videos/:id', deleteLimiter, (req, res) => {
    if (!SAFE_VIDEO_ID.test(req.params.id)) {
      res.status(400).json({ error: 'Некорректный идентификатор видео' });
      return;
    }
    const idx = dbState.videos.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Видео не найдено' });
      return;
    }

    const post = dbState.videos[idx];
    const providedToken =
      typeof req.headers['x-delete-token'] === 'string'
        ? req.headers['x-delete-token'].trim()
        : '';
    if (
      !post.deleteTokenHash ||
      !SAFE_HEX_64.test(post.deleteTokenHash) ||
      !SAFE_HEX_48.test(providedToken)
    ) {
      res.status(403).json({ error: 'Нет прав на удаление этого видео' });
      return;
    }

    const expectedBuf = Buffer.from(post.deleteTokenHash, 'hex');
    const actualBuf = Buffer.from(hashToken(providedToken), 'hex');
    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      res.status(403).json({ error: 'Неверный ключ удаления' });
      return;
    }

    if (post.uploadFilename && SAFE_MEDIA_FILENAME.test(post.uploadFilename)) {
      const resolved = path.resolve(UPLOADS_DIR, post.uploadFilename);
      if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    }

    dbState.videos.splice(idx, 1);
    saveDatabase(dbState);
    res.json({ deleted: true });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
