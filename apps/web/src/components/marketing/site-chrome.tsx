import Link from 'next/link';

export function BrandMark({ className = 'h-9 w-9 text-base' }: { className?: string }) {
  return <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-xl bg-primary-900 font-bold text-white ${className}`}>B</span>;
}

/** Header for the public marketing pages (landing, pricing). */
export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-ink-200/70 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-primary-500">
          <BrandMark />
          <span className="font-serif text-xl tracking-wide text-primary-900">BoutiqueWare</span>
        </Link>
        <nav aria-label="Main" className="ml-auto flex items-center gap-1 text-sm font-semibold text-ink-600 sm:gap-2">
          <Link href="/#features" className="hidden rounded-lg px-3 py-2 hover:text-primary-700 md:block">Features</Link>
          <Link href="/#how-it-works" className="hidden rounded-lg px-3 py-2 hover:text-primary-700 md:block">How it works</Link>
          <Link href="/pricing" className="rounded-lg px-2 py-2 hover:text-primary-700 sm:px-3">Pricing</Link>
          <Link href="/login" className="rounded-lg px-2 py-2 hover:text-primary-700 sm:px-3">Sign in</Link>
          <Link href="/signup" className="hidden rounded-lg bg-primary-700 px-4 py-2 text-white shadow-sm hover:bg-primary-800 sm:block">Start free trial</Link>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-ink-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-ink-500 sm:flex-row sm:items-center sm:px-6">
        <div className="flex items-center gap-2.5">
          <BrandMark className="h-7 w-7 text-xs" />
          <span className="font-serif text-base text-primary-900">BoutiqueWare</span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2 sm:ml-auto">
          <Link href="/#features" className="hover:text-primary-700">Features</Link>
          <Link href="/pricing" className="hover:text-primary-700">Pricing</Link>
          <Link href="/login" className="hover:text-primary-700">Sign in</Link>
          <Link href="/signup" className="hover:text-primary-700">Start free trial</Link>
        </nav>
        <p className="text-xs sm:ml-6">&copy; {new Date().getFullYear()} BoutiqueWare</p>
      </div>
    </footer>
  );
}
