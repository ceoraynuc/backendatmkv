import mongoose, { Model, Types } from 'mongoose';

/** Key/value platform configuration editable by admins. */
export interface ISetting {
  _id: Types.ObjectId;
  key: string;
  value: unknown;
  updatedBy?: Types.ObjectId;
  updatedAt: Date;
}

const SettingSchema = new mongoose.Schema<ISetting>(
  {
    key: { type: String, required: true, unique: true, maxlength: 100 },
    value: { type: mongoose.Schema.Types.Mixed },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { collection: 'settings', timestamps: { createdAt: false, updatedAt: true } },
);

const SettingModel: Model<ISetting> =
  (mongoose.models.Setting as Model<ISetting>) ||
  mongoose.model<ISetting>('Setting', SettingSchema);

export default SettingModel;
