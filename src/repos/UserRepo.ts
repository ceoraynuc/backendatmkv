import UserModel, {
  IUser,
  IUserDocument,
  PRIVATE_USER_FIELDS,
} from '@src/models/User.model';

/******************************************************************************
  Mongoose-only user repository. (The old MockOrm / database.json store from
  the project template has been removed.)
******************************************************************************/

/** Get one user (full document, including the password hash) by email. */
function getByEmail(email: string): Promise<IUserDocument | null> {
  return UserModel.findOne({ email: email.toLowerCase() });
}

/** Get one user by id without private fields. */
async function getPublicById(id: string): Promise<Partial<IUser> | null> {
  return UserModel.findById(id).select(PRIVATE_USER_FIELDS).lean<Partial<IUser>>();
}

async function existsByEmail(email: string): Promise<boolean> {
  const found = await UserModel.exists({ email: email.toLowerCase() });
  return !!found;
}

async function deleteAllUsers(): Promise<void> {
  await UserModel.deleteMany({});
}

export default {
  getByEmail,
  getPublicById,
  existsByEmail,
  deleteAllUsers,
} as const;
