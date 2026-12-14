import mongoose, { Model, Types } from 'mongoose';

/** One answer in a quiz attempt. */
export interface IAnswer {
  questionId: Types.ObjectId;
  /** Selected option (mcq / true-false). */
  selectedIndex?: number | null;
  /** Free text (short-answer). */
  text?: string | null;
  isCorrect: boolean;
  pointsAwarded: number;
}

/** A student's quiz attempt ("responses" collection). */
export interface IResponse {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  quizId: Types.ObjectId;
  subjectId: Types.ObjectId;
  attemptNumber: number;
  answers: IAnswer[];
  score: number;
  maxScore: number;
  percent: number;
  startedAt: Date;
  submittedAt?: Date | null;
  /** True when the server closed the attempt after the timer ran out. */
  timedOut: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AnswerSchema = new mongoose.Schema<IAnswer>(
  {
    questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
    selectedIndex: { type: Number, default: null },
    text: { type: String, default: null, maxlength: 2000 },
    isCorrect: { type: Boolean, default: false },
    pointsAwarded: { type: Number, default: 0 },
  },
  { _id: false },
);

const ResponseSchema = new mongoose.Schema<IResponse>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    quizId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quiz', required: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    answers: { type: [AnswerSchema], default: [] },
    score: { type: Number, default: 0 },
    maxScore: { type: Number, default: 0 },
    percent: { type: Number, default: 0 },
    startedAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    timedOut: { type: Boolean, default: false },
  },
  { collection: 'responses', timestamps: true },
);

ResponseSchema.index({ userId: 1, quizId: 1 });
ResponseSchema.index({ quizId: 1, submittedAt: -1 });

const ResponseModel: Model<IResponse> =
  (mongoose.models.Response as Model<IResponse>) ||
  mongoose.model<IResponse>('Response', ResponseSchema);

export default ResponseModel;
