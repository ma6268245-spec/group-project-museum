const $ = selector => document.querySelector(selector);
const form = $('#account-form');
const password = form.elements.password;
const displayName = form.elements.displayName;
const status = message => { $('#account-status').textContent = message; };
const showError = message => { $('#account-error').textContent = message; };
const signInErrors = {
  invalid_credentials: 'That email and password did not match. Use the password you created for Group Project Museum.',
  email_not_confirmed: 'Confirm your email using the link in your inbox, then sign in again.',
};
let client;
let authConfig;
let creating = false;
let recoveryUserId = null;
const recoveryRequest = $('#recovery-request');
const recoveryUpdate = $('#recovery-update');
const accountUrl = () => new URL('/account', location.origin);
const reminderSetting = $('#email-reminder-enabled');
const reminderStatus = $('#email-reminder-status');

reminderSetting.addEventListener('change', async () => {
  const requested = reminderSetting.checked;
  reminderSetting.disabled = true;
  try {
    const {data, error} = await client.rpc('set_museum_email_reminder_preference', {enable_email: requested});
    if (error) throw error;
    reminderSetting.checked = data;
    reminderStatus.textContent = data ? 'Email reminders enabled.' : 'Email reminders disabled.';
  } catch {
    reminderSetting.checked = !requested;
    reminderStatus.textContent = 'Could not save your preference. Try again.';
  } finally {
    reminderSetting.disabled = false;
  }
});

function showForm(signup) {
  recoveryUserId = null;
  creating = signup;
  form.hidden = false;
  recoveryRequest.hidden = recoveryUpdate.hidden = true;
  $('#forgot-password').hidden = signup;
  $('#account-profile').hidden = true;
  $('#email-reminder-settings').hidden = true;
  $('#session-actions').hidden = true;
  $('#name-field').hidden = !signup;
  displayName.required = signup;
  password.autocomplete = signup ? 'new-password' : 'current-password';
  password.minLength = signup ? 6 : 0;
  $('#account-title').textContent = signup ? 'Create your account' : 'Sign in';
  $('#account-submit').textContent = signup ? 'Create account' : 'Sign in';
  $('#account-mode').textContent = signup ? 'Back to sign in' : 'Create account';
  status('');
}

async function showProfile(user) {
  recoveryUserId = null;
  form.hidden = true;
  recoveryRequest.hidden = recoveryUpdate.hidden = true;
  $('#session-actions').hidden = false;
  $('#account-title').textContent = 'Your account';
  status('Loading your Account ID…');
  const requestedName = [user.user_metadata?.display_name, user.user_metadata?.full_name, user.user_metadata?.name]
    .find(name => typeof name === 'string' && name.trim())?.trim().slice(0, 80);
  const { data, error } = await client.rpc('ensure_museum_profile', {
    requested_name: requestedName || 'Museum member',
  });
  status('');
  if (error || !data?.account_id) {
    showError('Your account is signed in. The Account ID could not load. Refresh to try again.');
    return;
  }
  $('#account-name').textContent = data.display_name;
  $('#account-id').textContent = data.account_id;
  $('#account-profile').hidden = false;
  if (!user.email_confirmed_at || !user.email) return;
  try {
    const preference = await client.rpc('museum_email_reminder_preference');
    if (!preference.error) {
      reminderSetting.checked = preference.data;
      reminderStatus.textContent = '';
      $('#email-reminder-settings').hidden = false;
    }
  } catch {
    // The account remains usable when the optional reminder service is unavailable.
  }
}

function showRecoveryRequest(email = '') {
  form.hidden = recoveryUpdate.hidden = true;
  recoveryRequest.hidden = false;
  recoveryRequest.elements.email.value = email;
  $('#account-title').textContent = 'Reset your password';
  recoveryRequest.elements.email.focus();
}

$('#forgot-password').addEventListener('click', () => {
  status('');
  showError('');
  password.value = '';
  showRecoveryRequest(form.elements.email.value.trim());
});

$('#recovery-back').addEventListener('click', () => {
  form.elements.email.value = recoveryRequest.elements.email.value;
  showError('');
  showForm(false);
});

recoveryRequest.addEventListener('submit', async event => {
  event.preventDefault();
  const controls = [...recoveryRequest.elements];
  const email = recoveryRequest.elements.email.value.trim();
  controls.forEach(control => { control.disabled = true; });
  showError('');
  status('Requesting a reset link.');
  try {
    const {error} = await client.auth.resetPasswordForEmail(email, {redirectTo: accountUrl().href});
    if (error && !['user_not_found', 'email_not_confirmed'].includes(error.code)) throw error;
    status('If this address can receive a reset link, check your inbox and open it in this browser.');
  } catch {
    status('');
    showError('Could not request a reset link. Wait a moment and try again.');
  } finally {
    controls.forEach(control => { control.disabled = false; });
  }
});

recoveryUpdate.addEventListener('submit', async event => {
  event.preventDefault();
  const {password: newPassword, confirmation} = recoveryUpdate.elements;
  showError('');
  if (recoveryUpdate.hidden) return;
  if (newPassword.value !== confirmation.value) {
    showError('The passwords do not match.');
    confirmation.focus();
    return;
  }
  const controls = [...recoveryUpdate.elements];
  controls.forEach(control => { control.disabled = true; });
  status('Updating your password.');
  try {
    const {data, error} = await client.auth.getSession();
    const session = data?.session;
    if (error || !recoveryUserId || session?.user?.id !== recoveryUserId || !session.access_token) {
      recoveryUpdate.reset();
      showForm(false);
      showError('Your sign-in changed. Request a fresh reset link for your account.');
      return;
    }
    // Use the token we just checked. A different tab can switch the SDK's current user.
    const response = await fetch(new URL('/auth/v1/user', authConfig.url), {
      method: 'PUT',
      headers: {
        apikey: authConfig.publishableKey,
        Authorization: 'Bearer ' + session.access_token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({password: newPassword.value}),
    });
    const updated = await response.json();
    if (!response.ok) {
      throw Object.assign(new Error(updated.msg || updated.message), {code: updated.error_code});
    }
    recoveryUpdate.reset();
    const active = await client.auth.getSession();
    if (active.data?.session?.user?.id === recoveryUserId) await showProfile(updated);
    else showForm(false);
    status('Password updated.');
  } catch (error) {
    status('');
    showError(error.code === 'weak_password' || error.code === 'same_password'
      ? error.message : 'Could not update your password. Try again or request a fresh reset link.');
  } finally {
    controls.forEach(control => { control.disabled = false; });
  }
});

$('#google-signin').addEventListener('click', async () => {
  const google = $('#google-signin');
  google.disabled = true;
  password.value = '';
  showError('');
  status('Opening Google sign-in.');
  try {
    const settings = await fetch(new URL('/auth/v1/settings', authConfig.url), {
      headers: {apikey: authConfig.publishableKey},
    });
    if (!settings.ok) throw new Error('Auth settings unavailable');
    if (!(await settings.json()).external?.google) {
      status('');
      showError('Google sign-in is awaiting setup. You can sign in with email.');
      return;
    }
    const {data, error} = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {redirectTo: accountUrl().href, skipBrowserRedirect: true},
    });
    if (error || !data?.url) throw error || new Error('Missing sign-in URL');
    location.assign(data.url);
  } catch {
    status('');
    showError('Could not open Google sign-in. Try again or sign in with email.');
  } finally {
    google.disabled = false;
  }
});

$('#account-mode').addEventListener('click', () => {
  password.value = '';
  showError('');
  showForm(!creating);
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const controls = [...form.elements];
  const credentials = { email: form.elements.email.value.trim(), password: password.value };
  const name = displayName.value.trim();
  if (creating && !name) {
    showError('Enter a display name.');
    displayName.focus();
    return;
  }
  showError('');
  status(creating ? 'Creating your account…' : 'Signing in…');
  controls.forEach(control => { control.disabled = true; });
  try {
    const { data, error } = creating
      ? await client.auth.signUp({
        ...credentials,
        options: { data: { display_name: name }, emailRedirectTo: new URL('/account', location.origin).href },
      })
      : await client.auth.signInWithPassword(credentials);
    if (error) throw error;
    form.reset();
    if (data.session && data.user) await showProfile(data.user);
    else {
      showForm(false);
      form.elements.email.value = credentials.email;
      status('Check your email for a confirmation link. Open it in this browser, then sign in if prompted.');
    }
  } catch (error) {
    status('');
    showError(signInErrors[error.code] || (
      error.name === 'AuthRetryableFetchError' || error instanceof TypeError
        ? 'Could not reach Supabase. Check your connection and try again.'
        : error.message || 'Sign-in failed. Please try again.'
    ));
  } finally {
    controls.forEach(control => { control.disabled = false; });
  }
});

$('#sign-out').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  showError('');
  try {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
    $('#account-id').textContent = '';
    $('#account-name').textContent = '';
    showForm(false);
    status('Signed out.');
  } catch {
    showError('Could not sign out. Try again.');
  } finally { button.disabled = false; }
});

$('#copy-account').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#account-id').textContent);
    status('Account ID copied.');
  } catch { showError('Select and copy the displayed Account ID.'); }
});

try {
  const response = await fetch('/config.json');
  if (!response.ok) throw new Error('Configuration unavailable');
  const { supabase } = await response.json();
  if (!supabase) status('Supabase is not configured for this server.');
  else {
    authConfig = supabase;
    const callback = new URL(location.href);
    const fragment = new URLSearchParams(callback.hash.slice(1));
    const callbackFailed = callback.searchParams.has('error') || fragment.has('error');
    const code = callback.searchParams.get('code');
    client = window.supabase.createClient(supabase.url, supabase.publishableKey, {
      auth: { flowType: 'pkce', detectSessionInUrl: false },
    });
    if (callbackFailed || code) {
      history.replaceState(null, '', '/account');
      const result = callbackFailed ? null : await client.auth.exchangeCodeForSession(code);
      if (result?.data?.session && !result.error) {
        if (result.data.redirectType === 'recovery') {
          recoveryUserId = result.data.session.user.id;
          $('#account-title').textContent = 'Choose a new password';
          recoveryUpdate.hidden = false;
          status('');
          recoveryUpdate.elements.password.focus();
        } else {
          await showProfile(result.data.session.user);
        }
      } else {
        showForm(false);
        showError('This link could not be completed. Open it in the browser where you requested it, or try again.');
      }
    } else {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (data.session?.user) await showProfile(data.session.user);
      else showForm(false);
    }
  }
} catch {
  status('');
  showError('Could not connect to the account service. Refresh to try again.');
}
