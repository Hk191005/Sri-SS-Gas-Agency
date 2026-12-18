import fs from 'node:fs';
import path from 'node:path';

export const PRODUCTION_PROJECT_REF = 'fvhrydfquqkyyrbahzxh';

/**
 * Loads key=value pairs from a local .env file only if it exists.
 * Never overrides variables already provided via process.env (e.g. CI secrets),
 * never throws ENOENT when .env is absent, and never logs secret values.
 */
export function loadLocalEnvIfPresent(envFile = '.env') {
  const resolved = path.resolve(envFile);
  if (!fs.existsSync(resolved)) {
    return { loadedFromFile: false, path: resolved };
  }

  const content = fs.readFileSync(resolved, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!key || process.env[key] !== undefined) continue;
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }

  return { loadedFromFile: true, path: resolved };
}

export function isPlaceholderCredential(val) {
  if (!val || typeof val !== 'string') return true;
  const trimmed = val.trim().toLowerCase();
  return (
    trimmed.length === 0 ||
    trimmed.includes('placeholder') ||
    trimmed.includes('your-project') ||
    trimmed.includes('your_anon_key') ||
    trimmed === 'example'
  );
}

export function isProductionSupabaseUrl(url) {
  return typeof url === 'string' && url.toLowerCase().includes(PRODUCTION_PROJECT_REF);
}

/**
 * Validates required Supabase client environment configuration without revealing values.
 */
export function validateSupabaseEnv({ preferStaging = false, required = true } = {}) {
  const urlVar = preferStaging ? 'STAGING_SUPABASE_URL' : 'VITE_SUPABASE_URL';
  const keyVar = preferStaging ? 'STAGING_SUPABASE_ANON_KEY' : 'VITE_SUPABASE_ANON_KEY';

  const url = (process.env[urlVar] || '').trim();
  const anonKey = (process.env[keyVar] || '').trim();
  const missing = [];
  if (isPlaceholderCredential(url)) missing.push(urlVar);
  if (isPlaceholderCredential(anonKey)) missing.push(keyVar);

  if (missing.length > 0) {
    const message = `Missing required environment variable(s): ${missing.join(', ')}. Provide them via process.env (or local .env for development).`;
    if (required) {
      throw new Error(message);
    }
    return { valid: false, missing, url: '', anonKey: '', error: message };
  }

  const isLocalStagingUrl =
    preferStaging &&
    (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:'));

  if (!url.startsWith('https://') && !isLocalStagingUrl) {
    const err = `${urlVar} must be a valid https:// URL${preferStaging ? ' (or local http://127.0.0.1 / http://localhost staging endpoint)' : ''}.`;
    if (required) throw new Error(err);
    return { valid: false, missing: [], url: '', anonKey: '', error: err };
  }

  if (anonKey.length < 20) {
    const err = `${keyVar} looks invalid (length < 20).`;
    if (required) throw new Error(err);
    return { valid: false, missing: [], url: '', anonKey: '', error: err };
  }

  if (/service_role|sb_secret_/i.test(anonKey)) {
    const err = `${keyVar} appears to contain a private service-role/secret key, which is forbidden in client configuration.`;
    if (required) throw new Error(err);
    return { valid: false, missing: [], url: '', anonKey: '', error: err };
  }

  if (preferStaging && isProductionSupabaseUrl(url)) {
    const err = `Refusing staging DB tests against production project ref (${PRODUCTION_PROJECT_REF}). Configure an isolated staging Supabase project in ${urlVar}.`;
    if (required) throw new Error(err);
    return { valid: false, missing: [], url: '', anonKey: '', error: err };
  }

  return {
    valid: true,
    missing: [],
    url,
    anonKey,
    maskedHost: url.replace(/https:\/\/[^.]+\./, 'https://[PROJECT].'),
    keyLength: anonKey.length,
  };
}
