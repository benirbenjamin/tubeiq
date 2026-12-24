import { Link } from "react-router-dom";

export function LegalShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <Link to="/" className="flex items-center gap-2">
          <img src="/logo.svg" className="h-9 w-9" alt="TubeIQ" />
          <span className="text-xl font-extrabold text-white">
            Tube<span className="text-primary">IQ</span>
          </span>
        </Link>
        <nav className="flex items-center gap-4 text-sm text-muted-foreground">
          <Link to="/about" className="hover:text-white">About</Link>
          <Link to="/terms" className="hover:text-white">Terms</Link>
          <Link to="/privacy" className="hover:text-white">Privacy</Link>
          <Link to="/disclaimer" className="hover:text-white">Disclaimer</Link>
          <Link to="/login" className="hover:text-white">Sign in</Link>
        </nav>
      </header>
      <main className="mx-auto max-w-4xl px-6 pb-20">
        <h1 className="text-3xl font-extrabold text-white">{title}</h1>
        {subtitle && <p className="mt-2 text-muted-foreground">{subtitle}</p>}
        <div className="mt-8 space-y-6 text-sm leading-relaxed text-foreground/85">{children}</div>
      </main>
      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        <div className="mb-3 flex justify-center gap-4">
          <Link to="/about" className="hover:text-white">About</Link>
          <Link to="/terms" className="hover:text-white">Terms</Link>
          <Link to="/privacy" className="hover:text-white">Privacy</Link>
          <Link to="/disclaimer" className="hover:text-white">Disclaimer</Link>
        </div>
        © {new Date().getFullYear()} TubeIQ. All rights reserved.
      </footer>
    </div>
  );
}
