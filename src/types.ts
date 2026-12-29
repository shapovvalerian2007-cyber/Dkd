export interface VideoComment {
  id: string;
  nickname: string;
  text: string;
  createdAt: string;
}

export interface VideoPost {
  id: string;
  nickname: string;
  caption: string;
  tags: string[];
  soundTitle: string;
  videoUrl: string;
  posterUrl: string | null;
  aspectColor: string;
  durationSec: number;
  likesCount: number;
  viewsCount: number;
  comments: VideoComment[];
  createdAt: string;
}

export interface AuthorSummary {
  nickname: string;
  videosCount: number;
  totalLikes: number;
  totalViews: number;
  latestPosterUrl: string | null;
  latestVideoUrl: string;
  aspectColor: string;
}

export type FeedTab = 'feed' | 'popular' | 'explore' | 'saved';
