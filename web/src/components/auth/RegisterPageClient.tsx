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
import type { AuthUserResponse, RegisterRequest, SwitchModeRequest } from '@/lib/types';
import {
  normalizeAndValidateDisplayName,
  normalizeAndValidateEmail,
  validatePassword,
} from '@/lib/validation';
import { useAuth } from '@/providers/AuthProvider';

export default function RegisterPage() {
  const auth = useAuth();
  const router = useRouter();
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successName, setSuccessName] = useState<string | null>(null);
  const [wantsOrganizer, setWantsOrganizer] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    setWantsOrganizer(params.get('next') === 'organizer');
  }, []);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNameError(null);
    setEmailError(null);
    setPasswordError(null);
    setErrorMsg(null);
    setSuccessName(null);

    const nameResult = normalizeAndValidateDisplayName(nameRef.current?.value ?? '');
    const emailResult = normalizeAndValidateEmail(emailRef.current?.value ?? '');
    const passwordResult = validatePassword(passwordRef.current?.value ?? '');

    if (!nameResult.ok) setNameError(nameResult.error);
    if (!emailResult.ok) setEmailError(emailResult.error);
    if (!passwordResult.ok) setPasswordError(passwordResult.error);

    if (!nameResult.ok) {
      nameRef.current?.focus();
      return;
    }
    if (!emailResult.ok) {
      emailRef.current?.focus();
      return;
    }
    if (!passwordResult.ok) {
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const user = await postJson<RegisterRequest, AuthUserResponse>(
        '/api/v1/auth/register',
        {
          email: emailResult.value,
          password: passwordRef.current?.value ?? '',
          display_name: nameResult.value,
        },
      );
      let finalUser = user;
      if (wantsOrganizer) {
        try {
          finalUser = await postJson<SwitchModeRequest, AuthUserResponse>(
            '/api/v1/auth/mode',
            { mode: 'organizer' },
          );
          auth.setAuthenticatedUser(finalUser);
          auth.setMode('organizer');
        } catch {
          auth.setAuthenticatedUser(user);
        }
        setSuccessName(finalUser.display_name);
        router.push('/organizer');
        return;
      }
      setSuccessName(user.display_name);
      auth.setAuthenticatedUser(user);
      router.push('/');
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      heading={wantsOrganizer ? 'Załóż konto organizatora' : 'Utwórz darmowe konto'}
      subtitle={
        wantsOrganizer
          ? 'Tworzysz darmowe konto z dostępem do studia organizatora. W dowolnym momencie możesz też korzystać z trybu klienta.'
          : 'Zakładasz konto klienta do zapisów na zajęcia. Konto organizatora możesz utworzyć później w swoim profilu.'
      }
    >
      {auth.isLoggedIn && successName === null ? (
        <AlreadyLoggedInPanel />
      ) : (
        <>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="register-name" className="text-xs font-medium text-ink-secondary">
                Imię i nazwisko
              </label>
              <input
                ref={nameRef}
                id="register-name"
                name="display_name"
                type="text"
                autoComplete="name"
                aria-required="true"
                aria-invalid={nameError ? 'true' : 'false'}
                aria-describedby={nameError ? 'register-name-error' : undefined}
                onChange={() => {
                  setNameError(null);
                  setErrorMsg(null);
                }}
                placeholder="np. Anna Kowalska"
                className={inputClasses(Boolean(nameError), 'px-3.5')}
              />
              {nameError ? (
                <p id="register-name-error" role="alert" className="text-xs font-medium text-danger-600">
                  {nameError}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="register-email" className="text-xs font-medium text-ink-secondary">
                Adres e-mail
              </label>
              <input
                ref={emailRef}
                id="register-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                aria-required="true"
                aria-invalid={emailError ? 'true' : 'false'}
                aria-describedby={emailError ? 'register-email-error' : undefined}
                onChange={() => {
                  setEmailError(null);
                  setErrorMsg(null);
                }}
                placeholder="anna@example.pl"
                className={inputClasses(Boolean(emailError), 'px-3.5')}
              />
              {emailError ? (
                <p id="register-email-error" role="alert" className="text-xs font-medium text-danger-600">
                  {emailError}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="register-password" className="text-xs font-medium text-ink-secondary">
                Hasło
              </label>
              <div className="relative">
                <input
                  ref={passwordRef}
                  id="register-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  aria-required="true"
                  aria-invalid={passwordError ? 'true' : 'false'}
                  aria-describedby={passwordError ? 'register-password-error' : undefined}
                  onChange={() => {
                    setPasswordError(null);
                    setErrorMsg(null);
                  }}
                  placeholder="Minimum 8 znaków"
                  className={inputClasses(Boolean(passwordError), 'pl-3.5 pr-16')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer focus-ring"
                >
                  {showPassword ? 'Ukryj' : 'Pokaż'}
                </button>
              </div>
              {passwordError ? (
                <p id="register-password-error" role="alert" className="text-xs font-medium text-danger-600">
                  {passwordError}
                </p>
              ) : null}
              <span className="text-[11px] text-ink-muted">
                Użyj co najmniej 8 znaków (maks. 128).
              </span>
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
                  Konto utworzone dla {successName}. Sesja jest aktywna.{' '}
                  <Link href="/" className="font-semibold underline hover:text-ink">
                    Przejdź na stronę główną
                  </Link>
                </span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className={composeButtonClasses('primary', 'lg', true)}
            >
              {submitting ? 'Tworzenie konta...' : 'Załóż konto'}
            </button>
          </form>

          <p className="mt-6 border-t border-line pt-5 text-center text-sm text-ink-secondary">
            Masz już konto?{' '}
            <Link
              href={wantsOrganizer ? '/logowanie?next=organizer' : '/logowanie'}
              className="font-semibold text-brand-600 hover:text-brand-700"
            >
              Zaloguj się
            </Link>
          </p>
        </>
      )}
    </AuthShell>
  );
}
