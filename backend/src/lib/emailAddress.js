import { config } from '../config.js';

export const normalizeEmail = (email) => {
  if (typeof email !== 'string') {
    return null;
  }

  const normalized = email.trim().toLowerCase();

  if (
    normalized.length === 0 ||
    normalized.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) {
    return null;
  }

  return normalized;
};
// Empty allowlist is permitted only for local/development demos.
export const normalizeCorporateEmail = (value) => {
  const email = normalizeEmail(value);
  if (!email) return null;
  const domains = config.allowedEmailDomains;
  if (domains.length === 0) return config.isProduction ? null : email;
  return domains.includes(email.split('@')[1]) ? email : null;
};

export const requiresEmailVerification = (user) =>
  (user.role === 'user' && (!user.emailAllowed || !user.emailVerified)) ||
  (user.role === 'admin' && !user.emailVerified);
