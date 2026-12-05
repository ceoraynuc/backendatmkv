import mongoose, { Model, Types } from 'mongoose';

export interface IVideo {
  _id: Types.ObjectId;
  title: string;
  youtubeId: string;
  durationSeconds?: number;
  addedBy?: Types.ObjectId;
  addedAt: Date;
}

export interface IChapter {
  _id: Types.ObjectId;
  subjectId: Types.ObjectId;
  title: string;
  description: string;
  order: number;
  videos: IVideo[];
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const VideoSchema = new mongoose.Schema<IVideo>({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  youtubeId: { type: String, required: true, match: /^[A-Za-z0-9_-]{11}$/ },
  durationSeconds: { type: Number, min: 0 },
  addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  addedAt: { type: Date, default: Date.now },
});

const ChapterSchema = new mongoose.Schema<IChapter>(
  {
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 2000 },
    order: { type: Number, required: true, min: 1 },
    videos: { type: [VideoSchema], default: [] },
    isPublished: { type: Boolean, default: true },
  },
  { collection: 'chapters', timestamps: true },
);

ChapterSchema.index({ subjectId: 1, order: 1 }, { unique: true });

const ChapterModel: Model<IChapter> =
  (mongoose.models.Chapter as Model<IChapter>) ||
  mongoose.model<IChapter>('Chapter', ChapterSchema);

export default ChapterModel;
