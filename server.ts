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
const VALID_NICKNAME_REGEX = /^[\p{L}\p{N}_.-]{2,28}$/u;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeNickname(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^@+/, '').replace(/\s+/g, '_');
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
  const tempPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempPath, DB_PATH);
}

function toPublicVideo(post: StoredVideoPost): VideoPost {
  const { deleteTokenHash: _hiddenHash, uploadFilename: _hiddenFile, ...publicPost } = post;
  return publicPost;
}

const dbState = loadDatabase();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const extFromMime = ALLOWED_MIME_TO_EXT[file.mimetype.toLowerCase()];
    const rawExt = path.extname(file.originalname).toLowerCase();
    const safeExt = extFromMime ?? (rawExt === '.mp4' || rawExt === '.webm' || rawExt === '.mov' ? rawExt : '.mp4');
    const uniqueName = `vid_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${safeExt}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 60 * 1024 * 1024, // 60 MB
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const mime = file.mimetype.toLowerCase();
    const ext = path.extname(file.originalname).toLowerCase();
    const isAllowedMime = Boolean(ALLOWED_MIME_TO_EXT[mime]);
    const isAllowedExt = ext === '.mp4' || ext === '.webm' || ext === '.mov' || ext === '.m4v' || ext === '';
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
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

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
    const fileSize = stat.size;
    const ext = path.extname(filename).toLowerCase();
    const contentType = EXT_TO_MIME[ext] ?? 'video/mp4';
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = Number.parseInt(match[1], 10);
      const end = match[2] ? Math.min(Number.parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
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
      fs.createReadStream(resolvedPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(resolvedPath).pipe(res);
    }
  });

  // List videos with optional filtering and sorting
  app.get('/api/videos', (req, res) => {
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'new';
    const author = typeof req.query.author === 'string' ? req.query.author.trim().replace(/^@+/, '').toLowerCase() : '';
    const tag = typeof req.query.tag === 'string' ? req.query.tag.trim().replace(/^#+/, '').toLowerCase() : '';
    const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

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
    const sorted = dbState.videos.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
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
  app.post('/api/videos', (req, res) => {
    upload.single('video')(req, res, (err) => {
      if (err) {
        const message = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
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

      const cleanupFile = () => {
        const resolved = path.resolve(UPLOADS_DIR, file.filename);
        if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
        }
      };

      const nickname = normalizeNickname(req.body?.nickname);
      if (!nickname) {
        cleanupFile();
        res.status(400).json({
          error: 'Укажите ник от 2 до 28 символов (буквы, цифры, _, ., -).',
        });
        return;
      }

      const captionRaw = typeof req.body?.caption === 'string' ? req.body.caption.trim() : '';
      if (captionRaw.length > 280) {
        cleanupFile();
        res.status(400).json({ error: 'Описание должно быть не длиннее 280 символов.' });
        return;
      }

      const soundRaw = typeof req.body?.soundTitle === 'string' ? req.body.soundTitle.trim().slice(0, 80) : '';
      const durationParsed = Number(req.body?.durationSec);
      const durationSec = Number.isFinite(durationParsed) && durationParsed > 0 && durationParsed <= 600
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
  app.post('/api/videos/:id/like', (req, res) => {
    const post = dbState.videos.find((v) => v.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Видео не найдено' });
      return;
    }
    const action = req.body?.action === 'unlike' ? 'unlike' : 'like';
    if (action === 'like') {
      post.likesCount += 1;
    } else {
      post.likesCount = Math.max(0, post.likesCount - 1);
    }
    saveDatabase(dbState);
    res.json({ likesCount: post.likesCount });
  });

  // Increment view counter
  app.post('/api/videos/:id/view', (req, res) => {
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
  app.post('/api/videos/:id/comments', (req, res) => {
    const post = dbState.videos.find((v) => v.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Видео не найдено' });
      return;
    }

    const nickname = normalizeNickname(req.body?.nickname);
    if (!nickname) {
      res.status(400).json({ error: 'Укажите ник (2–28 символов: буквы, цифры, _, ., -).' });
      return;
    }

    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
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
  app.delete('/api/videos/:id', (req, res) => {
    const idx = dbState.videos.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Видео не найдено' });
      return;
    }

    const post = dbState.videos[idx];
    const providedToken = typeof req.headers['x-delete-token'] === 'string' ? req.headers['x-delete-token'].trim() : '';
    if (!post.deleteTokenHash || !providedToken) {
      res.status(403).json({ error: 'Нет прав на удаление этого видео' });
      return;
    }

    const expectedBuf = Buffer.from(post.deleteTokenHash, 'hex');
    const actualBuf = Buffer.from(hashToken(providedToken), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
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
