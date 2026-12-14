import mongoose, { Model, Types } from 'mongoose';

export interface ICompletedChapter {
  chapterId: Types.ObjectId;
  subjectId: Types.ObjectId;
  completedAt: Date;
}

export interface IDailyActivity {
  /** YYYY-MM-DD (UTC). */
  day: string;
  seconds: number;
}

/** One progress document per student. */
export interface IProgress {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  completedChapters: ICompletedChapter[];
  totalSeconds: number;
  /** Last 90 days of time spent, newest last. */
  daily: IDailyActivity[];
  lastActivityAt?: Date;
  lastChapterId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const ProgressSchema = new mongoose.Schema<IProgress>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    completedChapters: {
      type: [
        new mongoose.Schema<ICompletedChapter>(
          {
            chapterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Chapter', required: true },
            subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
            completedAt: { type: Date, default: Date.now },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    totalSeconds: { type: Number, default: 0, min: 0 },
    daily: {
      type: [
        new mongoose.Schema<IDailyActivity>(
          { day: { type: String, required: true }, seconds: { type: Number, default: 0 } },
          { _id: false },
        ),
      ],
      default: [],
    },
    lastActivityAt: { type: Date },
    lastChapterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Chapter', default: null },
  },
  { collection: 'progress', timestamps: true },
);

const ProgressModel: Model<IProgress> =
  (mongoose.models.Progress as Model<IProgress>) ||
  mongoose.model<IProgress>('Progress', ProgressSchema);

export default ProgressModel;
