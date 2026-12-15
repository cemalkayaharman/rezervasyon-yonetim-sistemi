import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import loginHandler from '../api/login.js';

const originalUsername = process.env.APP_USERNAME;
const originalPassword = process.env.APP_PASSWORD;

afterEach(() => {
  if (originalUsername === undefined) delete process.env.APP_USERNAME;
  else process.env.APP_USERNAME = originalUsername;
  if (originalPassword === undefined) delete process.env.APP_PASSWORD;
  else process.env.APP_PASSWORD = originalPassword;
});

async function login(body) {
  const response = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
    }
  };

  await loginHandler({
    method: 'POST',
    headers: { 'x-otorezerv': '1' },
    body
  }, response);

  return response;
}

test('accepts the password-only login form using the configured username', async () => {
  process.env.APP_USERNAME = 'fleet-manager';
  process.env.APP_PASSWORD = 'correct-horse';

  const response = await login({ password: 'correct-horse' });

  assert.equal(response.statusCode, 200);
  assert.match(response.headers['Set-Cookie'], /^otorezerv_session=/);
});

test('rejects a wrong password from the password-only login form', async () => {
  process.env.APP_USERNAME = 'fleet-manager';
  process.env.APP_PASSWORD = 'correct-horse';

  const response = await login({ password: 'wrong-password' });

  assert.equal(response.statusCode, 401);
});
