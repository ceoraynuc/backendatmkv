import mongoose, { Model, Types } from 'mongoose';

export const AUDIENCES = ['all', 'student', 'volunteer', 'admin'] as const;
export type Audience = (typeof AUDIENCES)[number];

export interface IAnnouncement {
  _id: Types.ObjectId;
  title: string;
  body: string;
  audience: Audience;
  /** Optional: only students of this subject. */
  subjectId?: Types.ObjectId | null;
  publishAt: Date;
  expiresAt?: Date | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const AnnouncementSchema = new mongoose.Schema<IAnnouncement>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 5000 },
    audience: { type: String, enum: AUDIENCES, default: 'all' },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
    publishAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'announcements', timestamps: true },
);

AnnouncementSchema.index({ audience: 1, publishAt: -1 });

const AnnouncementModel: Model<IAnnouncement> =
  (mongoose.models.Announcement as Model<IAnnouncement>) ||
  mongoose.model<IAnnouncement>('Announcement', AnnouncementSchema);

export default AnnouncementModel;
