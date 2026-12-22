import { LinkButton } from '@/components/design-system/Button';
import { BACK_TO_HOME, NOT_FOUND_BODY, NOT_FOUND_TITLE } from '@/lib/i18n';

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="max-w-md text-center">
        <p className="text-sm font-semibold text-brand-500">404</p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
          {NOT_FOUND_TITLE}
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">{NOT_FOUND_BODY}</p>
        <div className="mt-6 flex justify-center">
          <LinkButton href="/" variant="primary" size="md">
            {BACK_TO_HOME}
          </LinkButton>
        </div>
      </div>
    </main>
  );
}
