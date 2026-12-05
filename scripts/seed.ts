/* eslint-disable no-console, no-process-env */
/**
 * Seed an empty database with sample subjects, chapters, quizzes and one
 * user per role.
 *
 *   npm run seed              # refuses to run if users already exist
 *   npm run seed -- --force   # wipes the seeded collections first (dev only!)
 *
 * Passwords come from SEED_PASSWORD (default "ChangeMe123"). Change them
 * after the first login.
 */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

import { connectDB } from '../src/common/db';
import AnnouncementModel from '../src/models/Announcement.model';
import ChapterModel from '../src/models/Chapter.model';
import ProgressModel from '../src/models/Progress.model';
import QuizModel from '../src/models/Quiz.model';
import SubjectModel from '../src/models/Subject.model';
import UserModel from '../src/models/User.model';

const force = process.argv.includes('--force');
const password = process.env.SEED_PASSWORD ?? 'ChangeMe123';

const SUBJECTS = [
  {
    name: 'Physics',
    grade: '9-10',
    description: 'Motion, forces, energy and waves for classes 9 and 10.',
    chapters: ['Physical Quantities and Measurement', 'Kinematics', 'Dynamics', 'Turning Effect of Forces'],
  },
  {
    name: 'Chemistry',
    grade: '9-10',
    description: 'Matter, atomic structure and chemical bonding.',
    chapters: ['Fundamentals of Chemistry', 'Structure of Atoms', 'Periodic Table', 'Chemical Bonding'],
  },
  {
    name: 'Mathematics',
    grade: '9-10',
    description: 'Algebra, sets, logarithms and geometry.',
    chapters: ['Matrices and Determinants', 'Real and Complex Numbers', 'Logarithms', 'Algebraic Expressions'],
  },
  {
    name: 'Biology',
    grade: '11-12',
    description: 'Cells, biomolecules, enzymes and bioenergetics.',
    chapters: ['Biological Molecules', 'Enzymes', 'The Cell', 'Bioenergetics'],
  },
];

async function main(): Promise<void> {
  await connectDB();

  if (force) {
    if (process.env.NODE_ENV === 'production') throw new Error('--force is not allowed in production');
    await Promise.all([
      UserModel.deleteMany({}),
      SubjectModel.deleteMany({}),
      ChapterModel.deleteMany({}),
      QuizModel.deleteMany({}),
      ProgressModel.deleteMany({}),
      AnnouncementModel.deleteMany({}),
    ]);
  } else if (await UserModel.exists({})) {
    console.log('Database already has users. Run with --force to wipe and re-seed (development only).');
    return;
  }

  await Promise.all([
    UserModel.syncIndexes(),
    SubjectModel.syncIndexes(),
    ChapterModel.syncIndexes(),
    QuizModel.syncIndexes(),
  ]);

  const passwordHash = await bcrypt.hash(password, 10);
  const admin = await UserModel.create({ name: 'Admin', email: 'admin@mkv.local', role: 'admin', passwordHash });
  const volunteer = await UserModel.create({
    name: 'Volunteer Teacher',
    email: 'volunteer@mkv.local',
    role: 'volunteer',
    passwordHash,
    bio: 'Physics and maths volunteer.',
  });
  await UserModel.create({
    name: 'Student One',
    email: 'student@mkv.local',
    role: 'student',
    grade: '9',
    passwordHash,
    assignedVolunteer: volunteer._id,
  });

  for (const [i, s] of SUBJECTS.entries()) {
    const subject = await SubjectModel.create({
      name: s.name,
      grade: s.grade,
      slug: `${s.name.toLowerCase()}-${s.grade}`,
      description: s.description,
      order: i + 1,
      createdBy: admin._id,
    });

    for (const [j, title] of s.chapters.entries()) {
      const chapter = await ChapterModel.create({
        subjectId: subject._id,
        order: j + 1,
        title,
        description: `Chapter ${j + 1} of ${s.name}.`,
        // Placeholder lecture; replace with the real playlist videos.
        videos: [{ title: `${title} - lecture`, youtubeId: 'dQw4w9WgXcQ', durationSeconds: 600, addedBy: volunteer._id }],
      });

      if (j === 0) {
        await QuizModel.create({
          title: `${title} - quick check`,
          description: `Five-minute quiz on ${title.toLowerCase()}.`,
          subjectId: subject._id,
          chapterId: chapter._id,
          durationMinutes: 5,
          maxAttempts: 3,
          createdBy: volunteer._id,
          questions: [
            {
              type: 'mcq',
              prompt: `Which subject is "${title}" part of?`,
              options: ['Physics', 'Chemistry', 'Mathematics', 'Biology'],
              correctIndex: ['Physics', 'Chemistry', 'Mathematics', 'Biology'].indexOf(s.name),
              explanation: `"${title}" is chapter 1 of ${s.name}.`,
            },
            {
              type: 'true-false',
              prompt: 'Revising a chapter right after studying it helps you remember it.',
              options: ['True', 'False'],
              correctIndex: 0,
              explanation: 'Early review strengthens memory.',
            },
            {
              type: 'short-answer',
              prompt: 'Type the number of this chapter (digits).',
              acceptedAnswers: ['1', 'one'],
              explanation: 'This is chapter 1.',
            },
          ],
        });
      }
    }
  }

  await AnnouncementModel.create({
    title: 'Welcome to MK Volunteers',
    body: 'New lectures and quizzes are added every week. Ask your volunteer if you get stuck.',
    audience: 'all',
    createdBy: admin._id,
  });

  console.log('Seed complete. Sign in with:');
  for (const email of ['admin@mkv.local', 'volunteer@mkv.local', 'student@mkv.local']) {
    console.log(`  ${email} / ${password}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => void mongoose.disconnect());
