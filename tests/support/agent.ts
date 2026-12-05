import mongoose from 'mongoose';
import supertest, { Test } from 'supertest';
import TestAgent from 'supertest/lib/agent';
import { beforeAll } from 'vitest';

import app from '@src/server';

/******************************************************************************
  Route tests run without a database: queries fail fast instead of waiting
  for a connection, so only behaviour before the first query is tested here
  (auth guards, validation, CORS, error format).
******************************************************************************/

let agent: TestAgent<Test>;

beforeAll(() => {
  mongoose.set('bufferCommands', false);
  agent = supertest.agent(app);
});

export { agent };
