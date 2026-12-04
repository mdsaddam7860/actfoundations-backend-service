import Script from 'next/script';
import Link from 'next/link';

const ngoJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'NGO',
  name: 'Act Foundations',
  url: 'https://actfoundations.org',
  areaServed: { '@type': 'Country', name: 'India' },
};

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="theme-editorial min-h-screen flex flex-col">
      <Script id="ngo-jsonld" type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ngoJsonLd) }} />
      <header className="border-b border-[#E7E0D4] bg-[#FAF8F5]/95 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" className="font-serif text-xl font-semibold text-[#14532D]">
            Act Foundations
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-sm text-[#57534E]">
            <Link href="/qurbani-in-india">Qurbani</Link>
            <Link href="/aqiqah-in-india">Aqiqah</Link>
            <Link href="/zakat-in-india">Zakat</Link>
            <Link href="/water-wells-india">Water Wells</Link>
            <Link href="/transparency">Transparency</Link>
            <Link href="/track">Track Proof</Link>
          </nav>
          <Link href="/zakat-in-india" className="px-4 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-medium">
            Donate Now
          </Link>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-[#E7E0D4] bg-[#F2ECE1] py-10 text-sm text-[#57534E]">
        <div className="max-w-6xl mx-auto px-6 flex flex-col md:flex-row justify-between gap-4">
          <p>© {new Date().getFullYear()} Act Foundations — Direct Ground Execution in India.</p>
          <div className="flex gap-6">
            <Link href="/transparency">FCRA & 80G Disclosures</Link>
            <Link href="/portal">Donor Portal</Link>
            <Link href="/admin">Staff Admin</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
