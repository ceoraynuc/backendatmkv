import { notFound } from '@src/common/utils/http';
import StorageService from '@src/services/StorageService';
import UserModel, { IUser, PRIVATE_USER_FIELDS } from '@src/models/User.model';
import { effectiveStreak } from '@src/services/lib/streak';

/** Public profile shape returned to the owner. */
export function toProfile(user: Partial<IUser> & { _id?: unknown }) {
  return {
    id: String(user._id),
    name: user.name ?? '',
    email: user.email ?? '',
    role: user.role ?? 'student',
    status: user.status ?? 'active',
    grade: user.grade ?? null,
    phone: user.phone ?? null,
    city: user.city ?? null,
    bio: user.bio ?? null,
    avatarUrl: user.avatarUrl ?? null,
    enrolledSubjects: (user.enrolledSubjects ?? []).map(String),
    assignedVolunteer: user.assignedVolunteer ? String(user.assignedVolunteer) : null,
    streak: {
      current: effectiveStreak(user.streak, new Date()),
      longest: user.streak?.longest ?? 0,
    },
    notificationPrefs: user.notificationPrefs ?? null,
    lastActiveAt: user.lastActiveAt ?? null,
    joinedAt: user.created ?? null,
  };
}

/** Uploaded avatars live in private storage: hand out a signed URL. */
async function withAvatar(user: IUser & { _id: unknown }) {
  const profile = toProfile(user);
  if (user.avatarPath) {
    try {
      profile.avatarUrl = await StorageService.signedUrl(user.avatarPath, 24 * 3600);
    } catch {
      // Storage unavailable: fall back to avatarUrl (or none).
    }
  }
  return profile;
}

async function getProfile(userId: string) {
  const user = await UserModel.findById(userId).select(PRIVATE_USER_FIELDS).lean<IUser & { _id: unknown }>();
  if (!user) throw notFound('User');
  return withAvatar(user);
}

export interface ProfileUpdate {
  name?: string;
  grade?: string;
  phone?: string;
  city?: string;
  bio?: string;
  avatarUrl?: string;
  enrolledSubjects?: string[];
  notificationPrefs?: Partial<IUser['notificationPrefs']>;
}

/** Users can only edit their own profile; role/status/email are not editable here. */
async function updateProfile(userId: string, update: ProfileUpdate) {
  const set: Record<string, unknown> = {};
  for (const key of ['name', 'grade', 'phone', 'city', 'bio', 'avatarUrl', 'enrolledSubjects'] as const) {
    if (update[key] !== undefined) set[key] = update[key];
  }
  if (update.notificationPrefs) {
    for (const [k, v] of Object.entries(update.notificationPrefs)) {
      if (typeof v === 'boolean') set[`notificationPrefs.${k}`] = v;
    }
  }
  const user = await UserModel.findByIdAndUpdate(userId, { $set: set }, { new: true, runValidators: true })
    .select(PRIVATE_USER_FIELDS)
    .lean<IUser & { _id: unknown }>();
  if (!user) throw notFound('User');
  return withAvatar(user);
}

export default { getProfile, updateProfile, toProfile } as const;
