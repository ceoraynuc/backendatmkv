import mongoose, { Model, Types } from 'mongoose';

export const QUESTION_TYPES = ['mcq', 'true-false', 'short-answer'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export interface IQuizQuestion {
  _id: Types.ObjectId;
  type: QuestionType;
  prompt: string;
  /** Options for mcq (true-false uses ["True", "False"]). */
  options: string[];
  /** Index into options for mcq / true-false. */
  correctIndex?: number;
  /** Accepted answers for short-answer (compared case-insensitively). */
  acceptedAnswers: string[];
  explanation?: string;
  points: number;
}

export interface IQuiz {
  _id: Types.ObjectId;
  title: string;
  description: string;
  subjectId: Types.ObjectId;
  chapterId?: Types.ObjectId | null;
  questions: IQuizQuestion[];
  /** 0 = no time limit. */
  durationMinutes: number;
  /** 0 = unlimited attempts. */
  maxAttempts: number;
  showAnswersAfterSubmit: boolean;
  availableFrom?: Date | null;
  dueDate?: Date | null;
  isPublished: boolean;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const QuestionSchema = new mongoose.Schema<IQuizQuestion>({
  type: { type: String, enum: QUESTION_TYPES, required: true },
  prompt: { type: String, required: true, maxlength: 2000 },
  options: { type: [String], default: [] },
  correctIndex: { type: Number, min: 0 },
  acceptedAnswers: { type: [String], default: [] },
  explanation: { type: String, maxlength: 2000 },
  points: { type: Number, default: 1, min: 0 },
});

const QuizSchema = new mongoose.Schema<IQuiz>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 2000 },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
    chapterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Chapter', default: null },
    questions: { type: [QuestionSchema], default: [] },
    durationMinutes: { type: Number, default: 0, min: 0, max: 600 },
    maxAttempts: { type: Number, default: 1, min: 0, max: 100 },
    showAnswersAfterSubmit: { type: Boolean, default: true },
    availableFrom: { type: Date, default: null },
    dueDate: { type: Date, default: null },
    isPublished: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'quizzes', timestamps: true },
);

QuizSchema.index({ subjectId: 1, isPublished: 1 });
QuizSchema.index({ chapterId: 1 });
QuizSchema.index({ createdBy: 1 });

const QuizModel: Model<IQuiz> =
  (mongoose.models.Quiz as Model<IQuiz>) || mongoose.model<IQuiz>('Quiz', QuizSchema);

export default QuizModel;
