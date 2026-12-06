import { cp, copyFile, mkdir, writeFile } from 'node:fs/promises';

const path = relative => new URL(relative, import.meta.url);
const projectUrl = URL.parse(process.env.SUPABASE_URL?.trim() ?? '');
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
const configured = projectUrl?.protocol === 'https:' && projectUrl.href === projectUrl.origin + '/' &&
  /^sb_publishable_[a-zA-Z0-9_-]+$/.test(publishableKey ?? '');

if ((process.env.VERCEL || process.env.SUPABASE_URL || publishableKey) && !configured) {
  throw new Error('Configure the HTTPS Supabase project origin and publishable key before building.');
}

await cp(path('./public/'), path('./dist/'), { recursive: true });
await mkdir(path('./dist/vendor/'), { recursive: true });
await copyFile(
  path('./node_modules/@supabase/supabase-js/dist/umd/supabase.js'),
  path('./dist/vendor/supabase.js'),
);
await writeFile(path('./dist/config.json'), JSON.stringify({
  supabase: configured ? { url: projectUrl.origin, publishableKey } : null,
}));
