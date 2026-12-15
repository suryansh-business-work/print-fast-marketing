import { Router } from 'express';
import { Post, serializePost } from '../models/Post.js';
import { Submission, serializeSubmission } from '../models/Submission.js';
import { ah } from '../lib/http.js';
import { hasPermission, requireAuth } from '../middleware/auth.js';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

dashboardRouter.get('/', ah(async (req, res) => {
  const canBlogs = hasPermission(req, 'blogs');
  const canForms = hasPermission(req, 'forms');
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const [published, draft, total, unread, last7Days, recentSubmissions, recentPosts] = await Promise.all([
    Post.countDocuments({ status: 'published' }),
    Post.countDocuments({ status: 'draft' }),
    Submission.countDocuments({}),
    Submission.countDocuments({ status: 'new' }),
    Submission.countDocuments({ createdAt: { $gte: weekAgo } }),
    canForms ? Submission.find({ status: { $ne: 'archived' } }).sort({ createdAt: -1 }).limit(5) : [],
    canBlogs ? Post.find().select('-content').sort({ updatedAt: -1 }).limit(5) : [],
  ]);
  res.json({
    posts: { published, draft, total: published + draft },
    submissions: { total, unread, last7Days },
    recentSubmissions: recentSubmissions.map(serializeSubmission),
    recentPosts: recentPosts.map((p) => serializePost(p, false)),
  });
}));
