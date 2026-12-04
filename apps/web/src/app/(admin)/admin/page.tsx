export default function AdminDashboardPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-slate-900">Operations & Compliance Overview</h1>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[
          ['Total Raised (INR)', 'Connected to /api/v1/admin/dashboard/kpis'],
          ['Pending Proof Queue', 'QUEUED / SCHEDULED / EXECUTED'],
          ['FCRA ≥ ₹50,000 Flags', 'Quarterly & Annual Filing Watch'],
          ['FCRA Admin Cap', 'Monitored ≤ 20% Statutory Ceiling'],
        ].map(([title, sub]) => (
          <div key={title} className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs uppercase tracking-wider text-slate-500">{title}</p>
            <p className="text-sm text-slate-700 mt-2">{sub}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
