import mongoose, { Model, Types } from 'mongoose';

export const NOTIFICATION_TYPES = [
  'new-lecture',
  'new-quiz',
  'new-content',
  'assignment',
  'live-session',
  'announcement',
  'question-answered',
  'content-reviewed',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface INotification {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  /** Frontend path to open, e.g. /dashboard/student/quizzes/123 */
  link?: string;
  readAt?: Date | null;
  createdAt: Date;
}

const NotificationSchema = new mongoose.Schema<INotification>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, default: '', maxlength: 1000 },
    link: { type: String, maxlength: 500 },
    readAt: { type: Date, default: null },
  },
  { collection: 'notifications', timestamps: { createdAt: true, updatedAt: false } },
);

NotificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });

const NotificationModel: Model<INotification> =
  (mongoose.models.Notification as Model<INotification>) ||
  mongoose.model<INotification>('Notification', NotificationSchema);

export default NotificationModel;
