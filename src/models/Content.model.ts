import mongoose, { Model, Types } from 'mongoose';

export const CONTENT_TYPES = [
  'pdf-note',
  'image-note',
  'summary',
  'past-paper',
  'guess-paper',
] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

export const CONTENT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

/** Metadata for a file stored in Supabase Storage. */
export interface IContent {
  _id: Types.ObjectId;
  title: string;
  description: string;
  type: ContentType;
  subjectId?: Types.ObjectId | null;
  chapterId?: Types.ObjectId | null;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  uploadedBy: Types.ObjectId;
  status: ContentStatus;
  rejectionReason?: string;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  downloads: number;
  createdAt: Date;
  updatedAt: Date;
}

const ContentSchema = new mongoose.Schema<IContent>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 2000 },
    type: { type: String, enum: CONTENT_TYPES, required: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
    chapterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Chapter', default: null },
    storagePath: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 0 },
    originalName: { type: String, required: true, maxlength: 255 },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: CONTENT_STATUSES, default: 'pending' },
    rejectionReason: { type: String, maxlength: 1000 },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    downloads: { type: Number, default: 0 },
  },
  { collection: 'content', timestamps: true },
);

ContentSchema.index({ chapterId: 1 });
ContentSchema.index({ status: 1, createdAt: -1 });
ContentSchema.index({ type: 1 });
ContentSchema.index({ subjectId: 1, status: 1 });

const ContentModel: Model<IContent> =
  (mongoose.models.Content as Model<IContent>) ||
  mongoose.model<IContent>('Content', ContentSchema);

export default ContentModel;
