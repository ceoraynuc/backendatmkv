import mongoose, { Model, Types } from 'mongoose';

export interface ISubject {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  /** Class range, e.g. "9-10" or "11-12". */
  grade: string;
  thumbnailUrl?: string;
  order: number;
  isPublished: boolean;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SubjectSchema = new mongoose.Schema<ISubject>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, default: '', maxlength: 2000 },
    grade: { type: String, required: true, trim: true, maxlength: 20 },
    thumbnailUrl: { type: String, maxlength: 1000 },
    order: { type: Number, default: 0 },
    isPublished: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { collection: 'subjects', timestamps: true },
);

SubjectSchema.index({ grade: 1, order: 1 });

const SubjectModel: Model<ISubject> =
  (mongoose.models.Subject as Model<ISubject>) ||
  mongoose.model<ISubject>('Subject', SubjectSchema);

export default SubjectModel;
