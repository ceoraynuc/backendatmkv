import mongoose, { Document, Model, Types } from 'mongoose';

export type UserRole = 'student' | 'volunteer' | 'admin';
export type UserStatus = 'active' | 'blocked';

export const USER_ROLES: readonly UserRole[] = ['student', 'volunteer', 'admin'];

export interface IStreak {
  current: number;
  longest: number;
  /** Last day (YYYY-MM-DD, UTC) with learning activity. */
  lastActiveDay?: string;
}

export interface INotificationPrefs {
  email: boolean;
  newLecture: boolean;
  newQuiz: boolean;
  announcements: boolean;
  questionAnswered: boolean;
}

export interface IUser {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  // profile
  grade?: string;
  phone?: string;
  city?: string;
  bio?: string;
  avatarUrl?: string;
  /** Storage path of an uploaded avatar (resolved to a signed URL). */
  avatarPath?: string;
  enrolledSubjects: Types.ObjectId[];
  /** Volunteer responsible for this student (students only). */
  assignedVolunteer?: Types.ObjectId | null;
  streak: IStreak;
  notificationPrefs: INotificationPrefs;
  lastActiveAt?: Date;
  /** Bumped on logout / password change to revoke refresh tokens. */
  tokenVersion: number;
  resetTokenHash?: string;
  resetTokenExpiresAt?: Date;
  created: Date;
}

export interface IUserDocument extends IUser, Document {}

/** Fields that must never leave the server. */
export const PRIVATE_USER_FIELDS =
  '-passwordHash -resetTokenHash -resetTokenExpiresAt -tokenVersion';

const UserSchema = new mongoose.Schema<IUserDocument>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: USER_ROLES,
      default: 'student',
      index: true,
    },
    status: { type: String, enum: ['active', 'blocked'], default: 'active' },
    grade: { type: String, trim: true, maxlength: 20 },
    phone: { type: String, trim: true, maxlength: 30 },
    city: { type: String, trim: true, maxlength: 80 },
    bio: { type: String, trim: true, maxlength: 1000 },
    avatarUrl: { type: String, trim: true, maxlength: 1000 },
    avatarPath: { type: String, maxlength: 500 },
    enrolledSubjects: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Subject' }],
    assignedVolunteer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    streak: {
      current: { type: Number, default: 0 },
      longest: { type: Number, default: 0 },
      lastActiveDay: { type: String },
    },
    notificationPrefs: {
      email: { type: Boolean, default: false },
      newLecture: { type: Boolean, default: true },
      newQuiz: { type: Boolean, default: true },
      announcements: { type: Boolean, default: true },
      questionAnswered: { type: Boolean, default: true },
    },
    lastActiveAt: { type: Date },
    tokenVersion: { type: Number, default: 0 },
    resetTokenHash: { type: String },
    resetTokenExpiresAt: { type: Date },
    created: { type: Date, default: Date.now },
  },
  { collection: 'users' },
);

UserSchema.index({ role: 1, status: 1 });

const UserModel: Model<IUserDocument> =
  (mongoose.models.User as Model<IUserDocument>) ||
  mongoose.model<IUserDocument>('User', UserSchema);

export default UserModel;
