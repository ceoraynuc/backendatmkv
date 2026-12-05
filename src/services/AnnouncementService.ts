import { Types } from 'mongoose';

import { Role } from '@src/common/utils/http';
import AnnouncementModel from '@src/models/Announcement.model';

/** Announcements visible to a user right now (by role and subject). */
async function visibleTo(role: Role, subjectIds: Types.ObjectId[], limit = 20, skip = 0) {
  const now = new Date();
  const filter: Record<string, unknown> = {
    publishAt: { $lte: now },
    $and: [
      { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
      { $or: [{ audience: 'all' }, { audience: role }] },
    ],
  };
  if (role === 'student' && subjectIds.length) {
    (filter.$and as unknown[]).push({ $or: [{ subjectId: null }, { subjectId: { $in: subjectIds } }] });
  } else if (role === 'student') {
    (filter.$and as unknown[]).push({ subjectId: null });
  }

  const [items, total] = await Promise.all([
    AnnouncementModel.find(filter).sort({ publishAt: -1 }).skip(skip).limit(limit).populate('subjectId', 'name').lean(),
    AnnouncementModel.countDocuments(filter),
  ]);

  return {
    items: items.map((a) => {
      const subject = a.subjectId as unknown as { _id: Types.ObjectId; name?: string } | null;
      return {
        id: String(a._id),
        title: a.title,
        body: a.body,
        audience: a.audience,
        subjectId: subject ? String(subject._id) : null,
        subjectName: subject?.name ?? null,
        publishAt: a.publishAt,
        expiresAt: a.expiresAt ?? null,
      };
    }),
    total,
  };
}

export default { visibleTo } as const;
