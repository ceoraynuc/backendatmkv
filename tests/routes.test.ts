import { agent } from './support/agent';
import { bearer } from './support/tokens';

describe('API basics', () => {
  it('health returns 503 with the DB state when the database is down', async () => {
    const res = await agent.get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.db).toBe('disconnected');
  });

  it('unknown API routes return the JSON error format', async () => {
    const res = await agent.get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: 'Not found' });
  });

  it('invalid JSON is a 400 without a stack trace', async () => {
    const res = await agent.post('/api/auth/login').set('Content-Type', 'application/json').send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain('at ');
  });

  it('serves the OpenAPI spec', async () => {
    const res = await agent.get('/api/docs');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.paths['/quizzes/{id}/submit']).toBeDefined();
  });
});

describe('CORS', () => {
  it('allows the configured frontend origin', async () => {
    const res = await agent.options('/api/subjects').set('Origin', 'http://localhost:3000');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('blocks other origins', async () => {
    const res = await agent.options('/api/subjects').set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('auth validation', () => {
  it('requires email and password to log in', async () => {
    const res = await agent.post('/api/auth/login').send({ email: 'a@b.co' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Password is required');
  });

  it('rejects an invalid email on register', async () => {
    const res = await agent.post('/api/auth/register').send({ name: 'A', email: 'nope', password: 'abcdefg1' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Email is not valid');
  });

  it('rejects weak passwords on register', async () => {
    const res = await agent.post('/api/auth/register').send({ name: 'A', email: 'a@b.co', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least 8/);
  });

  it('rejects NoSQL operator objects', async () => {
    const res = await agent.post('/api/auth/login').send({ email: { $gt: '' }, password: { $gt: '' } });
    expect(res.status).toBe(400);
  });

  it('refresh without a token is 401', async () => {
    const res = await agent.post('/api/auth/refresh');
    expect(res.status).toBe(401);
  });
});

describe('role guards', () => {
  it('rejects requests without a token', async () => {
    for (const path of ['/api/user/me', '/api/quizzes', '/api/admin/users', '/api/volunteer/students', '/api/downloads']) {
      const res = await agent.get(path);
      expect(res.status, path).toBe(401);
    }
  });

  it('rejects a tampered token', async () => {
    const res = await agent.get('/api/user/me').set('Authorization', 'Bearer abc.def.ghi');
    expect(res.status).toBe(401);
  });

  it('volunteers cannot reach admin routes (T11.6)', async () => {
    for (const path of ['/api/admin/analytics', '/api/admin/users', '/api/admin/content', '/api/admin/audit-logs']) {
      const res = await agent.get(path).set('Authorization', bearer('volunteer'));
      expect(res.status, path).toBe(403);
    }
    const del = await agent.delete('/api/admin/subjects/64b000000000000000000002').set('Authorization', bearer('volunteer'));
    expect(del.status).toBe(403);
  });

  it('students cannot reach volunteer or admin routes', async () => {
    const res1 = await agent.get('/api/volunteer/students').set('Authorization', bearer('student'));
    const res2 = await agent.post('/api/volunteer/quizzes').set('Authorization', bearer('student')).send({});
    const res3 = await agent.post('/api/upload').set('Authorization', bearer('student'));
    expect([res1.status, res2.status, res3.status]).toEqual([403, 403, 403]);
  });

  it('only students take quizzes and track progress', async () => {
    const res1 = await agent.get('/api/quizzes').set('Authorization', bearer('volunteer'));
    const res2 = await agent.get('/api/user/progress').set('Authorization', bearer('admin'));
    expect([res1.status, res2.status]).toEqual([403, 403]);
  });

  it('validates ids before touching the database', async () => {
    const res = await agent.get('/api/quizzes/not-an-id').set('Authorization', bearer('student'));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Quiz id is not a valid id');
  });
});

describe('upload validation (route)', () => {
  it('requires multipart/form-data', async () => {
    const res = await agent.post('/api/upload').set('Authorization', bearer('volunteer')).send({ title: 'x' });
    expect(res.status).toBe(415);
  });
});
