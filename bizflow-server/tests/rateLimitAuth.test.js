import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'bizflow_rate_limit_test_secret_key_12345';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/bizflow_test';
process.env.API_RATE_LIMIT_MAX = '1000';
process.env.AUTH_RATE_LIMIT_MAX = '1';

const { default: app } = await import('../server.js');

test('auth rate limiter returns HTTP 429 after the configured limit', async () => {
  const first = await request(app)
    .post('/api/auth/login')
    .send({});
  assert.equal(first.status, 400, 'Invalid login payload is rejected before rate limiting kicks in');

  const limited = await request(app)
    .post('/api/auth/login')
    .send({});
  assert.equal(limited.status, 429);
  assert.equal(limited.body.message, 'Too many authentication attempts. Please try again later.');
});
