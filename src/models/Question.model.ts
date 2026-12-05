import mongoose, { Model, Types } from 'mongoose';

export interface IQuestionReply {
  _id: Types.ObjectId;
  authorId: Types.ObjectId;
  authorRole: 'student' | 'volunteer' | 'admin';
  body: string;
  createdAt: Date;
}

export type QuestionStatus = 'open' | 'answered' | 'closed';

/** Student question -> volunteer answer thread. */
export interface IQuestion {
  _id: Types.ObjectId;
  studentId: Types.ObjectId;
  /** Volunteer the question is routed to (the student's assigned volunteer). */
  volunteerId?: Types.ObjectId | null;
  subjectId?: Types.ObjectId | null;
  chapterId?: Types.ObjectId | null;
  title: string;
  body: string;
  status: QuestionStatus;
  replies: IQuestionReply[];
  createdAt: Date;
  updatedAt: Date;
}

const ReplySchema = new mongoose.Schema<IQuestionReply>({
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  authorRole: { type: String, enum: ['student', 'volunteer', 'admin'], required: true },
  body: { type: String, required: true, maxlength: 5000 },
  createdAt: { type: Date, default: Date.now },
});

const QuestionSchema = new mongoose.Schema<IQuestion>(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    volunteerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
    chapterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Chapter', default: null },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 5000 },
    status: { type: String, enum: ['open', 'answered', 'closed'], default: 'open' },
    replies: { type: [ReplySchema], default: [] },
  },
  { collection: 'questions', timestamps: true },
);

QuestionSchema.index({ studentId: 1, createdAt: -1 });
QuestionSchema.index({ volunteerId: 1, status: 1 });

const QuestionModel: Model<IQuestion> =
  (mongoose.models.Question as Model<IQuestion>) ||
  mongoose.model<IQuestion>('Question', QuestionSchema);

export default QuestionModel;
