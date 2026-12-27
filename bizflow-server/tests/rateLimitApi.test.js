import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'bizflow_rate_limit_test_secret_key_12345';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/bizflow_test';
process.env.API_RATE_LIMIT_MAX = '2';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

const { default: app } = await import('../server.js');

test('general API rate limiter returns HTTP 429 after the configured limit', async () => {
  const first = await request(app).get('/api/health');
  assert.notEqual(first.status, 429);
  assert.equal(first.headers['ratelimit-limit'], '2');

  const second = await request(app).get('/api/health');
  assert.notEqual(second.status, 429);

  const limited = await request(app).get('/api/health');
  assert.equal(limited.status, 429);
  assert.match(`${limited.text} ${JSON.stringify(limited.body)}`, /too many requests/i);
});
