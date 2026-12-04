import Link from 'next/link';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="theme-admin min-h-screen flex">
      <aside className="w-60 bg-white border-r border-slate-200 p-5 flex flex-col gap-2 text-sm">
        <div className="font-semibold text-base text-[#14532D] mb-4">Act Foundations Admin</div>
        <Link href="/admin" className="px-3 py-2 rounded hover:bg-slate-100">Dashboard KPIs</Link>
        <Link href="/admin/donations" className="px-3 py-2 rounded hover:bg-slate-100">Donations Ledger</Link>
        <Link href="/admin/fulfillments" className="px-3 py-2 rounded hover:bg-slate-100">Fulfillment & Proofs</Link>
        <Link href="/admin/compliance" className="px-3 py-2 rounded hover:bg-slate-100">FCRA & 80G Reports</Link>
        <Link href="/admin/cms" className="px-3 py-2 rounded hover:bg-slate-100">CMS & Causes</Link>
      </aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}
