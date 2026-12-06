import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const script = await readFile(new URL('../public/account.js', import.meta.url), 'utf8');

async function accountPage(path, client, googleEnabled = true, updatePassword) {
  const fields = new Map();
  function field(selector) {
    if (!fields.has(selector)) fields.set(selector, {
      hidden: true, textContent: '', elements: Object.assign([], {
        password: {focus() {}}, displayName: {}, email: {value: '', focus() {}}, confirmation: {focus() {}},
      }),
      addEventListener(event, handler) { this[event] = handler; },
      reset() {},
    });
    return fields.get(selector);
  }
  const location = new URL('http://localhost' + path);
  location.assign = url => { location.href = url; };
  await vm.runInNewContext('(async () => {' + script + '})()', {
    document: {querySelector: field}, URL, URLSearchParams, location,
    history: {replaceState(_, _title, url) { location.href = new URL(url, location); }},
    fetch: async (url, options) => options?.method === 'PUT' ? updatePassword(url, options) : ({
      ok: true,
      json: async () => url === '/config.json'
        ? {supabase: {url: 'https://project.example.test', publishableKey: 'test'}}
        : {external: {google: googleEnabled}},
    }),
    window: {supabase: {createClient: () => client}},
  });
  return {field, location};
}

const user = {id: 'member', email: 'member@example.test', email_confirmed_at: '2026-12-05', user_metadata: {full_name: 'Test member'}};
const rpc = (name, params) => {
      const result = name === 'ensure_museum_profile'
        ? {data: {account_id: 'GPM-TEST', display_name: params.requested_name}}
        : {error: {code: 'PGRST202'}};
      // Supabase RPC requests implement then() and do not expose Promise.catch().
      return {then(resolve) { resolve(result); }};
};

test('the signed-in account loads even when optional reminders are unavailable', async () => {
  const {field} = await accountPage('/account', {
    auth: {getSession: async () => ({data: {session: {user}}})}, rpc,
  });
  assert.equal(field('#account-profile').hidden, false);
  assert.equal(field('#account-id').textContent, 'GPM-TEST');
  assert.equal(field('#email-reminder-settings').hidden, true);
  assert.equal(field('#account-error').textContent, '');
});

test('Google sign-in uses the account callback and retains the assigned account identity', async () => {
  const {field, location} = await accountPage('/account', {
    auth: {
      getSession: async () => ({data: {session: null}}),
      async signInWithOAuth({provider, options}) {
        assert.equal(provider, 'google');
        assert.equal(options.redirectTo, 'http://localhost/account');
        return {data: {url: 'https://example.test/google-auth'}};
      },
    },
  });
  await field('#google-signin').click();
  assert.equal(location.pathname, '/google-auth');
  const callback = await accountPage('/account?code=oauth', {
    auth: {exchangeCodeForSession: async code => {
      assert.equal(code, 'oauth');
      return {data: {session: {user}, redirectType: null}};
    }}, rpc,
  });
  assert.equal(callback.field('#account-name').textContent, 'Test member');
  assert.equal(callback.field('#account-id').textContent, 'GPM-TEST');
  assert.equal(callback.location.search, '');
});

test('an unconfigured Google provider leaves email sign-in available', async () => {
  const {field, location} = await accountPage('/account', {
    auth: {getSession: async () => ({data: {session: null}})},
  }, false);
  await field('#google-signin').click();
  assert.match(field('#account-error').textContent, /awaiting setup/);
  assert.equal(field('#account-form').hidden, false);
  assert.equal(location.pathname, '/account');
});

test('password recovery requests the account redirect and only updates a valid recovery session', async () => {
  const event = {preventDefault() {}};
  let requested = false;
  const form = await accountPage('/account', {
    auth: {
      getSession: async () => ({data: {session: null}}),
      async resetPasswordForEmail(email, options) {
        assert.equal(email, user.email);
        assert.equal(options.redirectTo, 'http://localhost/account');
        requested = true;
        return {};
      },
    },
  });
  form.field('#account-form').elements.email.value = user.email;
  form.field('#forgot-password').click();
  await form.field('#recovery-request').submit(event);
  assert.equal(requested, true);

  let updates = 0;
  const auth = {
    async getSession() { return {data: {session: {user, access_token: 'recovery-test-token'}}}; },
    async exchangeCodeForSession(code) {
      return code === 'valid' ? {data: {session: {user}, redirectType: 'recovery'}} : {error: true};
    },
  };
  const expired = await accountPage('/account?code=expired', {auth, rpc});
  await expired.field('#recovery-update').submit(event);
  assert.equal(updates, 0);
  const callback = await accountPage('/account?code=valid', {auth, rpc}, true, (url, options) => {
    assert.equal(url.href, 'https://project.example.test/auth/v1/user');
    assert.equal(options.headers.Authorization, 'Bearer recovery-test-token');
    assert.deepEqual(JSON.parse(options.body), {password: 'test-password'});
    updates += 1;
    return {ok: true, json: async () => user};
  });
  const reset = callback.field('#recovery-update');
  assert.equal(reset.hidden, false);
  assert.equal(callback.field('#account-profile').hidden, true);
  reset.elements.password.value = 'test-password';
  await reset.submit(event);
  assert.equal(updates, 0);
  reset.elements.confirmation.value = 'test-password';
  await reset.submit(event);
  assert.equal(updates, 1);
  assert.equal(callback.field('#account-status').textContent, 'Password updated.');
});

test('an open password reset form cannot update a different signed-in account', async () => {
  let updates = 0;
  const {field} = await accountPage('/account?code=valid', {
    auth: {
      async exchangeCodeForSession() { return {data: {session: {user}, redirectType: 'recovery'}}; },
      async getSession() { return {data: {session: {user: {id: 'other-member'}, access_token: 'other-test-token'}}}; },
      async updateUser() { updates++; return {data: {user}}; },
    }, rpc,
  }, true, () => { updates++; throw new Error('Unexpected password update'); });
  const reset = field('#recovery-update');
  reset.elements.password.value = reset.elements.confirmation.value = 'test-password';
  await reset.submit({preventDefault() {}});
  assert.equal(updates, 0);
  assert.equal(reset.hidden, true);
  assert.match(field('#account-error').textContent, /fresh reset link/);
});
