import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'development';
process.env.MONGO_URI = process.env.TEST_RATE_MONGO_URI || 'mongodb://127.0.0.1:27017/bizflow_rate_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'bizflow_rate_limit_test_secret_1234567890';
process.env.UPLOAD_DIR = 'uploads-rate-test';
process.env.AUTH_RATE_LIMIT_MAX = '2';
process.env.API_RATE_LIMIT_MAX = '1000';
process.env.CLIENT_URL = 'http://localhost:5173';

const { app } = await import('../server.js');

const ISOLATED_TEST_DB_PATTERN = /(^|_)test($|_)/i;

before(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const databaseName = mongoose.connection.name;
  if (!ISOLATED_TEST_DB_PATTERN.test(databaseName) || databaseName.toLowerCase() === 'bizflow') {
    await mongoose.disconnect();
    throw new Error(`Refusing to run rate-limit tests against non-isolated database "${databaseName}".`);
  }
});

after(async () => {
  try {
    if (ISOLATED_TEST_DB_PATTERN.test(mongoose.connection.name)) {
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect();
  }
});

test('authentication rate limiting returns 429 after the configured threshold', async () => {
  const login = () => request(app)
    .post('/api/auth/login')
    .send({ email: 'rate.limit@example.com', password: 'wrong-password' });

  await login().expect(401);
  await login().expect(401);
  const limited = await login().expect(429);
  assert.match(limited.body.message, /Too many authentication attempts/i);
});
