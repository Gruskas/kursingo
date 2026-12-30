'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { CityAutocomplete } from '@/components/CityAutocomplete';
import {
  AlreadyLoggedInPanel,
  AuthShell,
  inputClasses,
} from '@/components/auth/AuthShell';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Modal } from '@/components/design-system/Modal';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBriefcase,
  IconCalendar,
  IconCheckCircle,
  IconGlobe,
  IconMail,
  IconMapPin,
  IconUsers,
} from '@/components/design-system/icons';
import { errorMessage, postJson } from '@/lib/api';
import type { AccountMode, AuthUserResponse, RegisterRequest } from '@/lib/types';
import {
  MAX_ORGANIZER_BIO_CHARS,
  MIN_REGISTRATION_AGE_YEARS,
  calculateAgeYears,
  evaluatePasswordStrength,
  normalizeAndValidateEmail,
  normalizeAndValidateFirstName,
  normalizeAndValidateLastName,
  normalizeAndValidateOptionalCity,
  normalizeAndValidateOptionalHttpUrl,
  normalizeAndValidateOptionalOrganizationName,
  normalizeAndValidateOrganizerBio,
  validateBirthDate,
  validatePassword,
} from '@/lib/validation';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

type LegalModalKind = 'terms' | 'privacy' | null;

const INSTAGRAM_DOMAINS = ['instagram.com', 'instagr.am'] as const;
const FACEBOOK_DOMAINS = ['facebook.com', 'fb.com', 'fb.me'] as const;

function maxBirthDateIso(now = new Date()): string {
  const year = now.getFullYear() - MIN_REGISTRATION_AGE_YEARS;
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function RegisterPage() {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const router = useRouter();

  const firstNameRef = useRef<HTMLInputElement>(null);
  const lastNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);
  const birthDateRef = useRef<HTMLInputElement>(null);
  const orgNameRef = useRef<HTMLInputElement>(null);
  const orgBioRef = useRef<HTMLTextAreaElement>(null);
  const orgContactEmailRef = useRef<HTMLInputElement>(null);
  const orgWebsiteRef = useRef<HTMLInputElement>(null);
  const orgInstagramRef = useRef<HTMLInputElement>(null);
  const orgFacebookRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);

  const [accountMode, setAccountMode] = useState<AccountMode>('customer');
  // Organizers follow a dedicated 2-step flow (1: account details, 2: organizer profile).
  // Customers complete registration in a single focused form.
  const [organizerStep, setOrganizerStep] = useState<1 | 2>(1);

  // Common fields (Klient + Organizator)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [city, setCity] = useState('');

  // Organizer-specific profile fields
  const [organizationName, setOrganizationName] = useState('');
  const [organizerBio, setOrganizerBio] = useState('');
  const [organizerContactEmail, setOrganizerContactEmail] = useState('');
  const [organizerWebsiteUrl, setOrganizerWebsiteUrl] = useState('');
  const [organizerInstagramUrl, setOrganizerInstagramUrl] = useState('');
  const [organizerFacebookUrl, setOrganizerFacebookUrl] = useState('');

  // Legal consents
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [legalModal, setLegalModal] = useState<LegalModalKind>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successName, setSuccessName] = useState<string | null>(null);

  // Field-level errors
  const [firstNameError, setFirstNameError] = useState<string | null>(null);
  const [lastNameError, setLastNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmPasswordError, setConfirmPasswordError] = useState<string | null>(null);
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const [cityError, setCityError] = useState<string | null>(null);
  const [orgNameError, setOrgNameError] = useState<string | null>(null);
  const [orgBioError, setOrgBioError] = useState<string | null>(null);
  const [orgContactEmailError, setOrgContactEmailError] = useState<string | null>(null);
  const [orgWebsiteError, setOrgWebsiteError] = useState<string | null>(null);
  const [orgInstagramError, setOrgInstagramError] = useState<string | null>(null);
  const [orgFacebookError, setOrgFacebookError] = useState<string | null>(null);
  const [termsError, setTermsError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('next') === 'organizer') {
      setAccountMode('organizer');
    }
  }, []);

  const wantsOrganizer = accountMode === 'organizer';
  const passwordStrength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const maxDob = useMemo(() => maxBirthDateIso(), []);
  const computedAge = useMemo(() => {
    if (!dateOfBirth) return null;
    const age = calculateAgeYears(dateOfBirth);
    return age !== null && age >= MIN_REGISTRATION_AGE_YEARS && age <= 120 ? age : null;
  }, [dateOfBirth]);
  const bioLength = Array.from(organizerBio).length;

  const strengthMeta = (() => {
    switch (passwordStrength.score) {
      case 0:
        return { label: '', tone: 'bg-line', text: 'text-ink-muted' };
      case 1:
        return {
          label: tr('Za krótkie', 'Too short'),
          tone: 'bg-danger-600',
          text: 'text-danger-600',
        };
      case 2:
        return {
          label: tr('Średnie', 'Fair'),
          tone: 'bg-amber-500',
          text: 'text-amber-600 dark:text-amber-400',
        };
      case 3:
        return {
          label: tr('Dobre', 'Good'),
          tone: 'bg-brand-500',
          text: 'text-brand-600',
        };
      case 4:
        return {
          label: tr('Silne', 'Strong'),
          tone: 'bg-success-600',
          text: 'text-success-600',
        };
    }
  })();

  const switchAccountMode = (nextMode: AccountMode) => {
    setAccountMode(nextMode);
    setOrganizerStep(1);
    setErrorMsg(null);
    setTermsError(null);
  };

  const validateBaseFields = (): boolean => {
    setFirstNameError(null);
    setLastNameError(null);
    setEmailError(null);
    setPasswordError(null);
    setConfirmPasswordError(null);
    setBirthDateError(null);
    setCityError(null);
    setErrorMsg(null);

    const firstRes = normalizeAndValidateFirstName(firstName);
    const lastRes = normalizeAndValidateLastName(lastName);
    const emailRes = normalizeAndValidateEmail(email);
    const passRes = validatePassword(password);
    const confirmErr =
      confirmPassword === ''
        ? tr('Powtórz hasło.', 'Confirm your password.')
        : confirmPassword !== password
          ? tr('Hasła muszą być identyczne.', 'Passwords must match.')
          : null;
    const dobRes = validateBirthDate(dateOfBirth, true);
    const cityRes = normalizeAndValidateOptionalCity(city);

    if (!firstRes.ok) setFirstNameError(firstRes.error);
    if (!lastRes.ok) setLastNameError(lastRes.error);
    if (!emailRes.ok) setEmailError(emailRes.error);
    if (!passRes.ok) setPasswordError(passRes.error);
    if (confirmErr) setConfirmPasswordError(confirmErr);
    if (!dobRes.ok) setBirthDateError(dobRes.error);
    if (!cityRes.ok) setCityError(cityRes.error);

    if (!firstRes.ok) {
      firstNameRef.current?.focus();
      return false;
    }
    if (!lastRes.ok) {
      lastNameRef.current?.focus();
      return false;
    }
    if (!emailRes.ok) {
      emailRef.current?.focus();
      return false;
    }
    if (!passRes.ok) {
      passwordRef.current?.focus();
      return false;
    }
    if (confirmErr) {
      confirmPasswordRef.current?.focus();
      return false;
    }
    if (!dobRes.ok) {
      birthDateRef.current?.focus();
      return false;
    }
    if (!cityRes.ok) return false;

    return true;
  };

  const handleNextOrganizerStep = () => {
    if (validateBaseFields()) {
      setOrganizerStep(2);
      window.setTimeout(() => {
        orgNameRef.current?.focus();
      }, 20);
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (wantsOrganizer && organizerStep === 1) {
      handleNextOrganizerStep();
      return;
    }
    if (submitting) return;

    setOrgNameError(null);
    setOrgBioError(null);
    setOrgContactEmailError(null);
    setOrgWebsiteError(null);
    setOrgInstagramError(null);
    setOrgFacebookError(null);
    setTermsError(null);
    setErrorMsg(null);
    setSuccessName(null);

    if (!validateBaseFields()) {
      if (wantsOrganizer) setOrganizerStep(1);
      return;
    }

    const firstRes = normalizeAndValidateFirstName(firstName);
    const lastRes = normalizeAndValidateLastName(lastName);
    const emailRes = normalizeAndValidateEmail(email);
    const dobRes = validateBirthDate(dateOfBirth, true);
    const cityRes = normalizeAndValidateOptionalCity(city);

    const orgNameRes = wantsOrganizer
      ? normalizeAndValidateOptionalOrganizationName(organizationName)
      : { ok: true as const, value: null };
    const orgBioRes = wantsOrganizer
      ? normalizeAndValidateOrganizerBio(organizerBio, true)
      : { ok: true as const, value: null };
    const orgContactEmailRes = wantsOrganizer
      ? normalizeAndValidateEmail(organizerContactEmail)
      : { ok: true as const, value: null };
    const orgWebsiteRes = wantsOrganizer
      ? normalizeAndValidateOptionalHttpUrl(
          organizerWebsiteUrl,
          'strony internetowej',
          'Website',
        )
      : { ok: true as const, value: null };
    const orgInstagramRes = wantsOrganizer
      ? normalizeAndValidateOptionalHttpUrl(
          organizerInstagramUrl,
          'Instagram',
          'Instagram',
          INSTAGRAM_DOMAINS,
        )
      : { ok: true as const, value: null };
    const orgFacebookRes = wantsOrganizer
      ? normalizeAndValidateOptionalHttpUrl(
          organizerFacebookUrl,
          'Facebook',
          'Facebook',
          FACEBOOK_DOMAINS,
        )
      : { ok: true as const, value: null };

    if (!orgNameRes.ok) setOrgNameError(orgNameRes.error);
    if (!orgBioRes.ok) setOrgBioError(orgBioRes.error);
    if (!orgContactEmailRes.ok) setOrgContactEmailError(orgContactEmailRes.error);
    if (!orgWebsiteRes.ok) setOrgWebsiteError(orgWebsiteRes.error);
    if (!orgInstagramRes.ok) setOrgInstagramError(orgInstagramRes.error);
    if (!orgFacebookRes.ok) setOrgFacebookError(orgFacebookRes.error);
    if (!acceptedTerms) {
      setTermsError(
        tr(
          'Zaakceptuj Regulamin i Politykę prywatności, aby założyć konto.',
          'Please accept the Terms of Service and Privacy Policy to continue.',
        ),
      );
    }

    if (!orgNameRes.ok) {
      orgNameRef.current?.focus();
      return;
    }
    if (!orgBioRes.ok) {
      orgBioRef.current?.focus();
      return;
    }
    if (!orgContactEmailRes.ok) {
      orgContactEmailRef.current?.focus();
      return;
    }
    if (!orgWebsiteRes.ok) {
      orgWebsiteRef.current?.focus();
      return;
    }
    if (!orgInstagramRes.ok) {
      orgInstagramRef.current?.focus();
      return;
    }
    if (!orgFacebookRes.ok) {
      orgFacebookRef.current?.focus();
      return;
    }
    if (!acceptedTerms) {
      termsRef.current?.focus();
      return;
    }
    if (!firstRes.ok || !lastRes.ok || !emailRes.ok || !dobRes.ok || !cityRes.ok) {
      if (wantsOrganizer) setOrganizerStep(1);
      return;
    }

    const fullDisplayName = `${firstRes.value} ${lastRes.value}`.slice(0, 80);

    setSubmitting(true);
    try {
      const payload: RegisterRequest = {
        email: emailRes.value,
        password,
        display_name: fullDisplayName,
        first_name: firstRes.value,
        last_name: lastRes.value,
        date_of_birth: dobRes.value,
        city: cityRes.value,
        preferred_locale: locale,
        account_mode: accountMode,
        organization_name: wantsOrganizer ? orgNameRes.value : null,
        organizer_bio: wantsOrganizer ? orgBioRes.value : null,
        organizer_contact_email: wantsOrganizer ? orgContactEmailRes.value : null,
        organizer_website_url: wantsOrganizer ? orgWebsiteRes.value : null,
        organizer_instagram_url: wantsOrganizer ? orgInstagramRes.value : null,
        organizer_facebook_url: wantsOrganizer ? orgFacebookRes.value : null,
        accepted_terms: true,
      };

      const user = await postJson<RegisterRequest, AuthUserResponse>(
        '/api/v1/auth/register',
        payload,
      );

      setSuccessName(user.display_name);
      auth.setAuthenticatedUser(user);
      if (wantsOrganizer) {
        auth.setMode('organizer');
        router.push('/organizer');
        return;
      }
      router.push('/');
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const renderConsentsBlock = () => (
    <div className="space-y-3 rounded-xl border border-line bg-surface-subtle/40 p-3.5">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          ref={termsRef}
          type="checkbox"
          checked={acceptedTerms}
          aria-required="true"
          aria-invalid={termsError ? 'true' : 'false'}
          onChange={(e) => {
            setAcceptedTerms(e.target.checked);
            setTermsError(null);
            setErrorMsg(null);
          }}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong text-brand-600 accent-brand-600 focus-ring cursor-pointer"
        />
        <span className="text-xs leading-relaxed text-ink-secondary">
          {tr('Akceptuję ', 'I accept the ')}
          <button
            type="button"
            onClick={() => setLegalModal('terms')}
            className="font-semibold text-brand-600 underline decoration-brand-600/40 underline-offset-2 hover:text-brand-700 cursor-pointer"
          >
            {tr('Regulamin serwisu', 'Terms of Service')}
          </button>
          {tr(' oraz ', ' and ')}
          <button
            type="button"
            onClick={() => setLegalModal('privacy')}
            className="font-semibold text-brand-600 underline decoration-brand-600/40 underline-offset-2 hover:text-brand-700 cursor-pointer"
          >
            {tr('Politykę prywatności (RODO)', 'Privacy Policy (GDPR)')}
          </button>
          {tr(
            ' i potwierdzam, że mam ukończone 16 lat.',
            ' and confirm I am at least 16 years old.',
          )}{' '}
          <span className="text-danger-600">*</span>
        </span>
      </label>
      {termsError ? (
        <p role="alert" className="text-xs font-medium text-danger-600">
          {termsError}
        </p>
      ) : null}
    </div>
  );

  const renderBaseFields = () => (
    <>
      {/* First + Last Name */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="register-first-name"
            className="text-xs font-medium text-ink-secondary"
          >
            {tr('Imię', 'First name')} <span className="text-danger-600">*</span>
          </label>
          <input
            ref={firstNameRef}
            id="register-first-name"
            name="first_name"
            type="text"
            autoComplete="given-name"
            value={firstName}
            aria-required="true"
            aria-invalid={firstNameError ? 'true' : 'false'}
            aria-describedby={firstNameError ? 'register-first-name-error' : undefined}
            onChange={(e) => {
              setFirstName(e.target.value);
              setFirstNameError(null);
              setErrorMsg(null);
            }}
            placeholder={tr('np. Anna', 'e.g. Anna')}
            className={inputClasses(Boolean(firstNameError), 'px-3.5')}
          />
          {firstNameError ? (
            <p
              id="register-first-name-error"
              role="alert"
              className="text-xs font-medium text-danger-600"
            >
              {firstNameError}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="register-last-name"
            className="text-xs font-medium text-ink-secondary"
          >
            {tr('Nazwisko', 'Last name')} <span className="text-danger-600">*</span>
          </label>
          <input
            ref={lastNameRef}
            id="register-last-name"
            name="last_name"
            type="text"
            autoComplete="family-name"
            value={lastName}
            aria-required="true"
            aria-invalid={lastNameError ? 'true' : 'false'}
            aria-describedby={lastNameError ? 'register-last-name-error' : undefined}
            onChange={(e) => {
              setLastName(e.target.value);
              setLastNameError(null);
              setErrorMsg(null);
            }}
            placeholder={tr('np. Kowalska', 'e.g. Smith')}
            className={inputClasses(Boolean(lastNameError), 'px-3.5')}
          />
          {lastNameError ? (
            <p
              id="register-last-name-error"
              role="alert"
              className="text-xs font-medium text-danger-600"
            >
              {lastNameError}
            </p>
          ) : null}
        </div>
      </div>

      {/* Email */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="register-email" className="text-xs font-medium text-ink-secondary">
          {wantsOrganizer
            ? tr('Adres e-mail do logowania', 'Login email address')
            : tr('Adres e-mail', 'Email address')}{' '}
          <span className="text-danger-600">*</span>
        </label>
        <input
          ref={emailRef}
          id="register-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          aria-required="true"
          aria-invalid={emailError ? 'true' : 'false'}
          aria-describedby={emailError ? 'register-email-error' : undefined}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailError(null);
            setErrorMsg(null);
          }}
          placeholder={tr('anna@example.pl', 'anna@example.com')}
          className={inputClasses(Boolean(emailError), 'px-3.5')}
        />
        {emailError ? (
          <p
            id="register-email-error"
            role="alert"
            className="text-xs font-medium text-danger-600"
          >
            {emailError}
          </p>
        ) : wantsOrganizer ? (
          <p className="text-[11px] text-ink-muted">
            {tr(
              'Prywatny adres do logowania — publiczny e-mail kontaktowy podasz w następnym kroku.',
              'Private login email — you will set your public contact email in the next step.',
            )}
          </p>
        ) : null}
      </div>

      {/* Password + Strength meter */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="register-password"
          className="text-xs font-medium text-ink-secondary"
        >
          {tr('Hasło', 'Password')} <span className="text-danger-600">*</span>
        </label>
        <div className="relative">
          <input
            ref={passwordRef}
            id="register-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={password}
            aria-required="true"
            aria-invalid={passwordError ? 'true' : 'false'}
            aria-describedby={passwordError ? 'register-password-error' : undefined}
            onChange={(e) => {
              setPassword(e.target.value);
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
          <p
            id="register-password-error"
            role="alert"
            className="text-xs font-medium text-danger-600"
          >
            {passwordError}
          </p>
        ) : null}

        {password.length > 0 ? (
          <div className="mt-1 space-y-2">
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4].map((segment) => (
                <span
                  key={segment}
                  className={`h-1.5 flex-1 rounded-full transition-colors ${
                    passwordStrength.score >= segment ? strengthMeta.tone : 'bg-line'
                  }`}
                />
              ))}
              <span className={`ml-1.5 text-[11px] font-semibold ${strengthMeta.text}`}>
                {strengthMeta.label}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {[
                {
                  met: passwordStrength.checks.minLength,
                  label: tr('8+ znaków', '8+ chars'),
                },
                {
                  met: passwordStrength.checks.hasCaseMix,
                  label: tr('Mała i wielka litera', 'Upper & lowercase'),
                },
                {
                  met: passwordStrength.checks.hasDigit,
                  label: tr('Cyfra', 'Number'),
                },
                {
                  met: passwordStrength.checks.hasSymbol,
                  label: tr('Znak specjalny', 'Symbol'),
                },
              ].map((item) => (
                <span
                  key={item.label}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium transition-colors ${
                    item.met
                      ? 'bg-success-50 text-success-600'
                      : 'bg-surface-subtle text-ink-muted'
                  }`}
                >
                  <span aria-hidden="true">{item.met ? '✓' : '·'}</span>
                  {item.label}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-ink-muted">
            {tr(
              'Minimum 8 znaków. Dla lepszego bezpieczeństwa dodaj wielką literę i cyfrę.',
              'At least 8 characters. Mix uppercase, numbers, and symbols for stronger security.',
            )}
          </span>
        )}
      </div>

      {/* Confirm Password */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="register-confirm-password"
          className="text-xs font-medium text-ink-secondary"
        >
          {tr('Powtórz hasło', 'Confirm password')} <span className="text-danger-600">*</span>
        </label>
        <div className="relative">
          <input
            ref={confirmPasswordRef}
            id="register-confirm-password"
            name="confirm_password"
            type={showConfirmPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirmPassword}
            aria-required="true"
            aria-invalid={confirmPasswordError ? 'true' : 'false'}
            aria-describedby={
              confirmPasswordError ? 'register-confirm-password-error' : undefined
            }
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              setConfirmPasswordError(null);
              setErrorMsg(null);
            }}
            placeholder={tr('Wpisz hasło ponownie', 'Re-enter your password')}
            className={inputClasses(Boolean(confirmPasswordError), 'pl-3.5 pr-16')}
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword((value) => !value)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer focus-ring"
          >
            {showConfirmPassword ? tr('Ukryj', 'Hide') : tr('Pokaż', 'Show')}
          </button>
        </div>
        {confirmPasswordError ? (
          <p
            id="register-confirm-password-error"
            role="alert"
            className="text-xs font-medium text-danger-600"
          >
            {confirmPasswordError}
          </p>
        ) : confirmPassword.length > 0 && confirmPassword === password ? (
          <p className="text-[11px] font-medium text-success-600">
            ✓ {tr('Hasła są zgodne', 'Passwords match')}
          </p>
        ) : null}
      </div>

      {/* Date of birth + Optional City */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="register-dob"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary"
            >
              <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
              <span>
                {tr('Data urodzenia', 'Date of birth')}{' '}
                <span className="text-danger-600">*</span>
              </span>
            </label>
            {computedAge !== null ? (
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">
                {tr(`${computedAge} lat`, `${computedAge} yrs`)}
              </span>
            ) : null}
          </div>
          <input
            ref={birthDateRef}
            id="register-dob"
            name="date_of_birth"
            type="date"
            min="1906-01-01"
            max={maxDob}
            value={dateOfBirth}
            aria-required="true"
            aria-invalid={birthDateError ? 'true' : 'false'}
            aria-describedby={birthDateError ? 'register-dob-error' : 'register-dob-hint'}
            onChange={(e) => {
              setDateOfBirth(e.target.value);
              setBirthDateError(null);
              setErrorMsg(null);
            }}
            className={inputClasses(Boolean(birthDateError), 'px-3.5')}
          />
          {birthDateError ? (
            <p
              id="register-dob-error"
              role="alert"
              className="text-xs font-medium text-danger-600"
            >
              {birthDateError}
            </p>
          ) : (
            <p id="register-dob-hint" className="text-[11px] leading-relaxed text-ink-muted">
              {tr(
                'Wymagane ukończone 16 lat. Młodszych uczestników dodasz później w profilu.',
                'Minimum age 16. Younger participants can be added later in your profile.',
              )}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
            <IconMapPin className="h-3.5 w-3.5 text-ink-muted" />
            <span>
              {tr('Miasto', 'City')}{' '}
              <span className="font-normal text-ink-muted">
                ({tr('opcjonalne', 'optional')})
              </span>
            </span>
          </span>
          <CityAutocomplete
            id="register-city"
            value={city}
            onChange={(next) => {
              setCity(next);
              setCityError(null);
              setErrorMsg(null);
            }}
            placeholder={tr('np. Warszawa', 'e.g. Warsaw')}
            ariaLabel={tr('Miasto', 'City')}
          />
          {cityError ? (
            <p role="alert" className="text-xs font-medium text-danger-600">
              {cityError}
            </p>
          ) : (
            <p className="text-[11px] leading-relaxed text-ink-muted">
              {wantsOrganizer
                ? tr(
                    'Dzięki podaniu miasta pokażemy zajęcia w Twojej okolicy oraz wyświetlimy je na profilu organizatora.',
                    'Helps show classes in your area and displays your city on your public organizer profile.',
                  )
                : tr(
                    'Podaj miasto, abyśmy mogli domyślnie pokazywać Ci zajęcia i kursy w Twojej okolicy.',
                    'Enter your city so we can show you classes and courses in your area by default.',
                  )}
            </p>
          )}
        </div>
      </div>
    </>
  );

  return (
    <AuthShell
      maxWidth="lg"
      heading={
        wantsOrganizer
          ? tr('Załóż konto organizatora', 'Create an organizer account')
          : tr('Utwórz darmowe konto', 'Create your free account')
      }
      subtitle={
        wantsOrganizer
          ? tr(
              'Uzupełnij dane konta oraz profil organizatora, aby od razu publikować zajęcia i przyjmować zapisy.',
              'Set up your account and organizer profile so you can start publishing classes right away.',
            )
          : tr(
              'Zapisuj siebie i swoje dzieci na kursy, odkrywaj zajęcia w okolicy i rozmawiaj bezpośrednio z organizatorami.',
              'Book courses for yourself or your children, discover local classes, and message organizers directly.',
            )
      }
    >
      {auth.isLoggedIn && successName === null ? (
        <AlreadyLoggedInPanel />
      ) : (
        <>
          {/* Account type selector — always visible at top before form branches */}
          <fieldset className="mb-5 space-y-2">
            <legend className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {tr('Wybierz rodzaj konta', 'Choose your account type')}
            </legend>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => switchAccountMode('customer')}
                aria-pressed={accountMode === 'customer'}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer focus-ring ${
                  accountMode === 'customer'
                    ? 'border-brand-500 bg-brand-50/75 shadow-xs dark:bg-brand-500/12'
                    : 'border-line bg-surface hover:border-line-strong'
                }`}
              >
                <span
                  className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    accountMode === 'customer'
                      ? 'bg-brand-600 text-white'
                      : 'bg-surface-subtle text-ink-secondary'
                  }`}
                >
                  <IconUsers className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <span>{tr('Klient', 'Customer')}</span>
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-ink-secondary">
                    {tr(
                      'Szukam zajęć i kursów dla siebie lub dzieci — szybka rejestracja w 1 kroku',
                      'Browse & book classes for myself or kids — quick 1-step sign-up',
                    )}
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => switchAccountMode('organizer')}
                aria-pressed={accountMode === 'organizer'}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer focus-ring ${
                  accountMode === 'organizer'
                    ? 'border-brand-500 bg-brand-50/75 shadow-xs dark:bg-brand-500/12'
                    : 'border-line bg-surface hover:border-line-strong'
                }`}
              >
                <span
                  className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    accountMode === 'organizer'
                      ? 'bg-brand-600 text-white'
                      : 'bg-surface-subtle text-ink-secondary'
                  }`}
                >
                  <IconBriefcase className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <span>{tr('Organizator', 'Organizer')}</span>
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-ink-secondary">
                    {tr(
                      'Prowadzę zajęcia, kursy lub szkołę — 2 kroki z konfiguracją profilu działalności',
                      'Host classes, courses, or a studio — 2 steps with public profile setup',
                    )}
                  </span>
                </span>
              </button>
            </div>
          </fieldset>

          {/* 2-step progress indicator only for Organizer flow */}
          {wantsOrganizer ? (
            <div className="mb-6">
              <div className="flex items-center justify-between text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setOrganizerStep(1)}
                  className={`inline-flex items-center gap-2 rounded-md transition-colors cursor-pointer focus-ring ${
                    organizerStep === 1
                      ? 'text-brand-600'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <span
                    className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                      organizerStep === 1
                        ? 'bg-brand-600 text-white'
                        : 'bg-success-50 text-success-600 ring-1 ring-success-600/25'
                    }`}
                  >
                    {organizerStep > 1 ? '✓' : '1'}
                  </span>
                  <span>{tr('Dane konta', 'Account details')}</span>
                </button>

                <span className="mx-3 h-px flex-1 bg-line" aria-hidden="true" />

                <span
                  className={`inline-flex items-center gap-2 ${
                    organizerStep === 2 ? 'text-brand-600' : 'text-ink-muted'
                  }`}
                >
                  <span
                    className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                      organizerStep === 2
                        ? 'bg-brand-600 text-white'
                        : 'bg-surface-subtle text-ink-muted ring-1 ring-line'
                    }`}
                  >
                    2
                  </span>
                  <span>{tr('Profil organizatora', 'Organizer profile')}</span>
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className="h-full rounded-full bg-brand-600 transition-all duration-300"
                  style={{ width: organizerStep === 1 ? '50%' : '100%' }}
                />
              </div>
            </div>
          ) : null}

          <form onSubmit={onSubmit} noValidate className="space-y-4">
            {!wantsOrganizer ? (
              /* Customer: single clean step */
              <>
                {renderBaseFields()}
                {renderConsentsBlock()}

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
                    <IconCheckCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {tr(
                        `Konto utworzone dla ${successName}. Sesja jest aktywna.`,
                        `Account created for ${successName}. Your session is active.`,
                      )}{' '}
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
                  {submitting
                    ? tr('Tworzenie konta...', 'Creating account...')
                    : tr('Załóż konto klienta', 'Create customer account')}
                </button>
              </>
            ) : organizerStep === 1 ? (
              /* Organizer Step 1: Account details */
              <>
                {renderBaseFields()}

                <button
                  type="submit"
                  className={composeButtonClasses('primary', 'lg', true)}
                >
                  <span>
                    {tr('Dalej: Profil organizatora', 'Continue: Organizer profile')}
                  </span>
                  <IconArrowRight className="h-4 w-4" />
                </button>
              </>
            ) : (
              /* Organizer Step 2: Dedicated organizer profile setup */
              <>
                {/* Compact Step 1 summary */}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">
                      {firstName.trim()} {lastName.trim()} ·{' '}
                      <span className="text-brand-600">
                        {tr('Organizator', 'Organizer')}
                      </span>
                    </p>
                    <p className="truncate text-ink-secondary">
                      {email.trim()}
                      {city.trim() ? ` · ${city.trim()}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOrganizerStep(1)}
                    className="shrink-0 rounded px-1.5 py-0.5 font-semibold text-brand-600 hover:text-brand-700 cursor-pointer focus-ring"
                  >
                    {tr('Zmień', 'Edit')}
                  </button>
                </div>

                {/* Professional / business name (optional) */}
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="register-org-name"
                    className="text-xs font-medium text-ink-secondary"
                  >
                    {tr(
                      'Nazwa profesjonalna (firma, studio, szkoła)',
                      'Professional name (business, studio, school)',
                    )}{' '}
                    <span className="font-normal text-ink-muted">
                      ({tr('opcjonalnie', 'optional')})
                    </span>
                  </label>
                  <input
                    ref={orgNameRef}
                    id="register-org-name"
                    name="organization_name"
                    type="text"
                    autoComplete="organization"
                    value={organizationName}
                    aria-invalid={orgNameError ? 'true' : 'false'}
                    onChange={(e) => {
                      setOrganizationName(e.target.value);
                      setOrgNameError(null);
                      setErrorMsg(null);
                    }}
                    placeholder={tr(
                      'np. Akademia Pływania Delfin, Studio Tańca Rytm',
                      'e.g. Bright Studio Academy',
                    )}
                    className={inputClasses(Boolean(orgNameError), 'px-3.5')}
                  />
                  {orgNameError ? (
                    <p role="alert" className="text-xs font-medium text-danger-600">
                      {orgNameError}
                    </p>
                  ) : (
                    <p className="text-[11px] text-ink-muted">
                      {tr(
                        'Wypełnij, jeśli działasz pod marką lub nazwą firmy. Zostaw puste, aby występować pod własnym imieniem i nazwiskiem.',
                        'Fill in if you operate as a business or studio. Leave blank to use your personal name.',
                      )}
                    </p>
                  )}
                </div>

                {/* Activity / business description (required for organizer) */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="register-org-bio"
                      className="text-xs font-medium text-ink-secondary"
                    >
                      {tr('Opis działalności', 'About your activities')}{' '}
                      <span className="text-danger-600">*</span>
                    </label>
                    <span
                      className={`text-[11px] tabular-nums ${
                        bioLength > MAX_ORGANIZER_BIO_CHARS
                          ? 'font-semibold text-danger-600'
                          : 'text-ink-muted'
                      }`}
                    >
                      {bioLength}/{MAX_ORGANIZER_BIO_CHARS}
                    </span>
                  </div>
                  <textarea
                    ref={orgBioRef}
                    id="register-org-bio"
                    name="organizer_bio"
                    rows={4}
                    value={organizerBio}
                    aria-required="true"
                    aria-invalid={orgBioError ? 'true' : 'false'}
                    onChange={(e) => {
                      setOrganizerBio(e.target.value);
                      setOrgBioError(null);
                      setErrorMsg(null);
                    }}
                    placeholder={tr(
                      'Napisz, jakie zajęcia prowadzisz, dla jakiej grupy wiekowej i czym wyróżnia się Twoja oferta...',
                      'Describe the classes you teach, who they are for, and your experience...',
                    )}
                    className={`w-full rounded-[var(--radius-control)] border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors focus-ring ${
                      orgBioError
                        ? 'border-danger-600 focus:border-danger-600'
                        : 'border-line-strong hover:border-brand-300 focus:border-brand-500'
                    }`}
                  />
                  {orgBioError ? (
                    <p role="alert" className="text-xs font-medium text-danger-600">
                      {orgBioError}
                    </p>
                  ) : null}
                </div>

                {/* Public contact email (visible to everyone) */}
                <div className="flex flex-col gap-1.5 rounded-xl border border-brand-500/25 bg-brand-50/35 p-3.5 dark:bg-brand-500/5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="register-org-contact-email"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink"
                    >
                      <IconMail className="h-3.5 w-3.5 text-brand-600" />
                      <span>
                        {tr('E-mail kontaktowy', 'Contact email')}{' '}
                        <span className="text-danger-600">*</span>
                      </span>
                      <Badge tone="brand" className="ml-1">
                        {tr('Widoczny dla wszystkich', 'Publicly visible')}
                      </Badge>
                    </label>
                    {email.trim() && organizerContactEmail.trim() !== email.trim() ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOrganizerContactEmail(email.trim());
                          setOrgContactEmailError(null);
                        }}
                        className="text-[11px] font-semibold text-brand-600 hover:underline cursor-pointer"
                      >
                        {tr('Użyj adresu z konta', 'Use login email')}
                      </button>
                    ) : null}
                  </div>
                  <input
                    ref={orgContactEmailRef}
                    id="register-org-contact-email"
                    name="organizer_contact_email"
                    type="email"
                    inputMode="email"
                    value={organizerContactEmail}
                    aria-required="true"
                    aria-invalid={orgContactEmailError ? 'true' : 'false'}
                    onChange={(e) => {
                      setOrganizerContactEmail(e.target.value);
                      setOrgContactEmailError(null);
                      setErrorMsg(null);
                    }}
                    placeholder={tr('kontakt@twojestudio.pl', 'contact@yourstudio.com')}
                    className={inputClasses(Boolean(orgContactEmailError), 'px-3.5')}
                  />
                  {orgContactEmailError ? (
                    <p role="alert" className="text-xs font-medium text-danger-600">
                      {orgContactEmailError}
                    </p>
                  ) : (
                    <p className="text-[11px] text-ink-muted">
                      {tr(
                        'Ten adres będzie publicznie widoczny na Twoim profilu organizatora, aby uczestnicy mogli się z Tobą skontaktować.',
                        'This email will be publicly displayed on your organizer profile so participants can reach you.',
                      )}
                    </p>
                  )}
                </div>

                {/* Optional website */}
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="register-org-website"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary"
                  >
                    <IconGlobe className="h-3.5 w-3.5 text-ink-muted" />
                    <span>
                      {tr('Strona internetowa', 'Website')}{' '}
                      <span className="font-normal text-ink-muted">
                        ({tr('opcjonalnie', 'optional')})
                      </span>
                    </span>
                  </label>
                  <input
                    ref={orgWebsiteRef}
                    id="register-org-website"
                    name="organizer_website_url"
                    type="url"
                    value={organizerWebsiteUrl}
                    aria-invalid={orgWebsiteError ? 'true' : 'false'}
                    onChange={(e) => {
                      setOrganizerWebsiteUrl(e.target.value);
                      setOrgWebsiteError(null);
                      setErrorMsg(null);
                    }}
                    placeholder="https://twojastrona.pl"
                    className={inputClasses(Boolean(orgWebsiteError), 'px-3.5')}
                  />
                  {orgWebsiteError ? (
                    <p role="alert" className="text-xs font-medium text-danger-600">
                      {orgWebsiteError}
                    </p>
                  ) : null}
                </div>

                {/* Optional Social Media */}
                <div className="space-y-2.5 rounded-xl border border-line bg-surface-subtle/30 p-3.5">
                  <p className="text-xs font-medium text-ink-secondary">
                    {tr('Social media', 'Social media')}{' '}
                    <span className="font-normal text-ink-muted">
                      ({tr('opcjonalnie', 'optional')})
                    </span>
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="register-org-instagram"
                        className="text-[11px] font-medium text-ink-muted"
                      >
                        Instagram
                      </label>
                      <input
                        ref={orgInstagramRef}
                        id="register-org-instagram"
                        name="organizer_instagram_url"
                        type="url"
                        value={organizerInstagramUrl}
                        aria-invalid={orgInstagramError ? 'true' : 'false'}
                        onChange={(e) => {
                          setOrganizerInstagramUrl(e.target.value);
                          setOrgInstagramError(null);
                          setErrorMsg(null);
                        }}
                        placeholder="https://instagram.com/twoje_studio"
                        className={inputClasses(Boolean(orgInstagramError), 'px-3.5')}
                      />
                      {orgInstagramError ? (
                        <p role="alert" className="text-xs font-medium text-danger-600">
                          {orgInstagramError}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="register-org-facebook"
                        className="text-[11px] font-medium text-ink-muted"
                      >
                        Facebook
                      </label>
                      <input
                        ref={orgFacebookRef}
                        id="register-org-facebook"
                        name="organizer_facebook_url"
                        type="url"
                        value={organizerFacebookUrl}
                        aria-invalid={orgFacebookError ? 'true' : 'false'}
                        onChange={(e) => {
                          setOrganizerFacebookUrl(e.target.value);
                          setOrgFacebookError(null);
                          setErrorMsg(null);
                        }}
                        placeholder="https://facebook.com/twoje.studio"
                        className={inputClasses(Boolean(orgFacebookError), 'px-3.5')}
                      />
                      {orgFacebookError ? (
                        <p role="alert" className="text-xs font-medium text-danger-600">
                          {orgFacebookError}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>

                {renderConsentsBlock()}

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
                    <IconCheckCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {tr(
                        `Konto organizatora utworzone dla ${successName}.`,
                        `Organizer account created for ${successName}.`,
                      )}{' '}
                      <Link href="/organizer" className="font-semibold underline hover:text-ink">
                        {tr('Przejdź do panelu organizatora', 'Go to organizer studio')}
                      </Link>
                    </span>
                  </div>
                ) : null}

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setErrorMsg(null);
                      setOrganizerStep(1);
                    }}
                    className={composeButtonClasses('secondary', 'lg', false, 'shrink-0')}
                  >
                    <IconArrowLeft className="h-4 w-4" />
                    <span>{tr('Wróć', 'Back')}</span>
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className={composeButtonClasses('primary', 'lg', true)}
                  >
                    {submitting
                      ? tr('Tworzenie konta...', 'Creating account...')
                      : tr('Załóż konto organizatora', 'Create organizer account')}
                  </button>
                </div>
              </>
            )}
          </form>

          <p className="mt-6 border-t border-line pt-5 text-center text-sm text-ink-secondary">
            {tr('Masz już konto?', 'Already have an account?')}{' '}
            <Link
              href={wantsOrganizer ? '/logowanie?next=organizer' : '/logowanie'}
              className="font-semibold text-brand-600 hover:text-brand-700"
            >
              {tr('Zaloguj się', 'Log in')}
            </Link>
          </p>
        </>
      )}

      <Modal
        open={legalModal !== null}
        onClose={() => setLegalModal(null)}
        title={
          legalModal === 'terms'
            ? tr('Regulamin serwisu Kursingo', 'Kursingo Terms of Service')
            : tr('Polityka prywatności i RODO', 'Privacy Policy & GDPR')
        }
        subtitle={tr('Podsumowanie najważniejszych zasad', 'Summary of key terms')}
        size="md"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={legalModal === 'terms' ? '/regulamin' : '/polityka-prywatnosci'}
              target="_blank"
              rel="noopener noreferrer"
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Otwórz pełny dokument', 'Open full document')}
            </Link>
            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              {tr('Rozumiem', 'Got it')}
            </button>
          </div>
        }
      >
        {legalModal === 'terms' ? (
          <div className="space-y-3 text-sm leading-relaxed text-ink-secondary">
            <p>
              {tr(
                '1. Konto w Kursingo może założyć osoba, która ukończyła 16 lat. Rodzice i opiekunowie mogą dodawać profile dzieci w zakładce Uczestnicy.',
                '1. Accounts on Kursingo are available to users aged 16 and older. Parents and guardians may add child profiles under Participants.',
              )}
            </p>
            <p>
              {tr(
                '2. Kursingo umożliwia wyszukiwanie, rezerwowanie i zarządzanie kursami, zajęciami i warsztatami prowadzonymi przez zweryfikowanych i niezależnych organizatorów.',
                '2. Kursingo enables browsing, booking, and managing courses, classes, and workshops hosted by independent organizers.',
              )}
            </p>
            <p>
              {tr(
                '3. Użytkownik zobowiązuje się do podawania prawdziwych danych kontaktowych, przestrzegania zasad bezpieczeństwa na czacie oraz poszanowania regulaminów organizatorów.',
                '3. Users agree to provide accurate contact details, follow community chat guidelines, and respect organizer policies.',
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-3 text-sm leading-relaxed text-ink-secondary">
            <p>
              {tr(
                '1. Twoje dane (imię, nazwisko, adres e-mail, data urodzenia i opcjonalnie miasto) przetwarzamy wyłącznie w celu prowadzenia konta, pokazywania zajęć w okolicy, realizacji rezerwacji i kontaktu z organizatorem wybranych zajęć.',
                '1. We process your details (name, email, date of birth, and optional city) strictly to operate your account, show nearby classes, fulfill bookings, and enable communication with your chosen organizers.',
              )}
            </p>
            <p>
              {tr(
                '2. W przypadku konta organizatora podany opis działalności, publiczny e-mail kontaktowy, strona WWW oraz linki do social media są widoczne publicznie na profilu organizatora.',
                '2. For organizer accounts, your activity description, public contact email, website, and social media links are publicly visible on your organizer profile.',
              )}
            </p>
            <p>
              {tr(
                '3. Hasła są zabezpieczane algorytmem Argon2id, a sesje chronione ciasteczkami HttpOnly. Masz prawo do wglądu, edycji oraz trwałego usunięcia konta i danych osobowych w ustawieniach konta.',
                '3. Passwords are protected with Argon2id and sessions use HttpOnly cookies. You can view, edit, or permanently delete your account and personal data at any time in your settings.',
              )}
            </p>
          </div>
        )}
      </Modal>
    </AuthShell>
  );
}
