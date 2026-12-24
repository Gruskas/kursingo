'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import {
  AlreadyLoggedInPanel,
  AuthShell,
  inputClasses,
} from '@/components/auth/AuthShell';
import { composeButtonClasses } from '@/components/design-system/Button';
import { IconCheckCircle } from '@/components/design-system/icons';
import { errorMessage, postJson } from '@/lib/api';
import { normalizeAndValidateEmail } from '@/lib/validation';
import type { AuthUserResponse, LoginRequest } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

export default function LoginPage() {
  const auth = useAuth();
  const { tr } = useLocale();
  const router = useRouter();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successName, setSuccessName] = useState<string | null>(null);
  const [nextOrganizer, setNextOrganizer] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    setNextOrganizer(params.get('next') === 'organizer');
  }, []);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setEmailError(null);
    setPasswordError(null);
    setErrorMsg(null);
    setSuccessName(null);

    const rawEmail = emailRef.current?.value ?? '';
    const password = passwordRef.current?.value ?? '';

    const emailResult = normalizeAndValidateEmail(rawEmail);
    const passwordResult =
      password === '' ? tr('Wpisz swoje hasło.', 'Enter your password.') : null;

    if (!emailResult.ok) setEmailError(emailResult.error);
    if (passwordResult) setPasswordError(passwordResult);

    if (!emailResult.ok) {
      emailRef.current?.focus();
      return;
    }
    if (passwordResult) {
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const user = await postJson<LoginRequest, AuthUserResponse>(
        '/api/v1/auth/login',
        { email: emailResult.value, password },
      );
      setSuccessName(user.display_name);
      auth.setAuthenticatedUser(user);
      router.push(nextOrganizer ? '/organizer' : '/');
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      heading={tr('Witaj z powrotem', 'Welcome back')}
      subtitle={tr(
        'Zaloguj się, aby zarządzać zapisami lub swoimi grupami zajęć.',
        'Log in to manage your bookings or your activity groups.',
      )}
    >
      {auth.isLoggedIn && successName === null ? (
        <AlreadyLoggedInPanel />
      ) : (
        <>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-email" className="text-xs font-medium text-ink-secondary">
                {tr('Adres e-mail', 'Email address')}
              </label>
              <input
                ref={emailRef}
                id="login-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                aria-required="true"
                aria-invalid={emailError ? 'true' : 'false'}
                aria-describedby={emailError ? 'login-email-error' : undefined}
                onChange={() => {
                  setEmailError(null);
                  setErrorMsg(null);
                }}
                placeholder={tr('anna@example.pl', 'anna@example.com')}
                className={inputClasses(Boolean(emailError), 'px-3.5')}
              />
              {emailError ? (
                <p id="login-email-error" role="alert" className="text-xs font-medium text-danger-600">
                  {emailError}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-password" className="text-xs font-medium text-ink-secondary">
                {tr('Hasło', 'Password')}
              </label>
              <div className="relative">
                <input
                  ref={passwordRef}
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  aria-required="true"
                  aria-invalid={passwordError ? 'true' : 'false'}
                  aria-describedby={passwordError ? 'login-password-error' : undefined}
                  onChange={() => {
                    setPasswordError(null);
                    setErrorMsg(null);
                  }}
                  placeholder={tr('Minimum 8 znaków', 'At least 8 characters')}
                  className={inputClasses(Boolean(passwordError), 'pl-3.5 pr-16')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer focus-ring"
                >
                  {showPassword ? tr('Ukryj', 'Hide') : tr('Pokaż', 'Show')}
                </button>
              </div>
              {passwordError ? (
                <p id="login-password-error" role="alert" className="text-xs font-medium text-danger-600">
                  {passwordError}
                </p>
              ) : null}
            </div>

            {errorMsg ? (
              <div
                role="alert"
                className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
              >
                {errorMsg}
              </div>
            ) : null}

            {successName ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-[var(--radius-control)] border border-success-600/20 bg-success-50 px-3.5 py-2.5 text-xs font-medium text-success-600"
              >
                <IconCheckCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  {tr('Zalogowano pomyślnie jako', 'Successfully logged in as')} {successName}.{' '}
                  <Link href="/" className="font-semibold underline hover:text-ink">
                    {tr('Przejdź na stronę główną', 'Go to home page')}
                  </Link>
                </span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className={composeButtonClasses('primary', 'lg', true)}
            >
              {submitting ? tr('Logowanie...', 'Logging in...') : tr('Zaloguj się', 'Log in')}
            </button>
          </form>

          <p className="mt-6 border-t border-line pt-5 text-center text-sm text-ink-secondary">
            {tr('Nie masz jeszcze konta?', "Don't have an account yet?")}{' '}
            <Link
              href={nextOrganizer ? '/rejestracja?next=organizer' : '/rejestracja'}
              className="font-semibold text-brand-600 hover:text-brand-700"
            >
              {tr('Załóż konto', 'Sign up')}
            </Link>
          </p>
        </>
      )}
    </AuthShell>
  );
}
