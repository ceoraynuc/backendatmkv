import logger from 'jet-logger';
import { Types } from 'mongoose';

import NotificationModel, { NotificationType } from '@src/models/Notification.model';
import UserModel from '@src/models/User.model';
import { sendNotificationEmail } from '@src/services/EmailService';

export interface NotificationInput {
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
}

const PREF_BY_TYPE: Partial<Record<NotificationType, string>> = {
  'new-lecture': 'newLecture',
  'new-content': 'newLecture',
  'new-quiz': 'newQuiz',
  announcement: 'announcements',
  'question-answered': 'questionAnswered',
};

/**
 * Create in-app notifications for the given users and, when enabled by
 * config and by the user's preferences, send an email copy. Never throws.
 */
async function notifyUsers(userIds: (string | Types.ObjectId)[], input: NotificationInput): Promise<void> {
  const unique = [...new Set(userIds.map(String))];
  if (unique.length === 0) return;

  try {
    await NotificationModel.insertMany(
      unique.map((userId) => ({
        userId,
        type: input.type,
        title: input.title,
        body: input.body ?? '',
        link: input.link,
      })),
      { ordered: false },
    );

    const prefKey = PREF_BY_TYPE[input.type];
    const emailFilter: Record<string, unknown> = {
      _id: { $in: unique },
      status: 'active',
      'notificationPrefs.email': true,
    };
    if (prefKey) emailFilter[`notificationPrefs.${prefKey}`] = { $ne: false };

    const recipients = await UserModel.find(emailFilter).select('email').limit(500).lean();
    await Promise.allSettled(
      recipients.map((u) => sendNotificationEmail(u.email, input.title, input.body ?? '', input.link)),
    );
  } catch (err) {
    logger.err(err, true);
  }
}

/**
 * Notify the students of a subject: those enrolled in it, plus students who
 * have not chosen any subjects yet.
 */
async function notifySubjectStudents(
  subjectId: string | Types.ObjectId,
  input: NotificationInput,
): Promise<void> {
  const students = await UserModel.find({
    role: 'student',
    status: 'active',
    $or: [{ enrolledSubjects: subjectId }, { enrolledSubjects: { $size: 0 } }],
  })
    .select('_id')
    .limit(5000)
    .lean();
  await notifyUsers(
    students.map((s) => s._id),
    input,
  );
}

export default { notifyUsers, notifySubjectStudents } as const;
