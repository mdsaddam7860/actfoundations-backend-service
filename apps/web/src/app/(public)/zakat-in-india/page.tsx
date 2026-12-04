'use client';

import { useState } from 'react';
import { calculateZakat } from '@act/shared';

export default function ZakatInIndiaPage() {
  const [goldValue, setGold] = useState(0);
  const [silverValue, setSilver] = useState(0);
  const [cashAndBank, setCash] = useState(0);
  const [investmentsAndStocks, setInvestments] = useState(0);
  const [receivables, setReceivables] = useState(0);
  const [shortTermLiabilities, setLiabilities] = useState(0);
  const [nisabType, setNisabType] = useState<'silver' | 'gold'>('silver');

  const nisabThreshold = nisabType === 'silver' ? 620 : 7400; // USD benchmark
  const result = calculateZakat({
    goldValue,
    silverValue,
    cashAndBank,
    investmentsAndStocks,
    businessInventory: 0,
    receivables,
    shortTermLiabilities,
    nisabThreshold,
  });

  return (
    <section className="max-w-4xl mx-auto px-6 py-14">
      <h1 className="font-serif text-4xl text-[#14532D] mb-3">100% Zakat Calculator & Distribution in India</h1>
      <p className="text-[#57534E] mb-8">
        Calculate your annual Zakat al-Mal and ring-fence your contribution strictly as Zakat for verified Mustahiqeen in India.
      </p>

      <div className="grid md:grid-cols-2 gap-8 bg-[#F2ECE1] p-6 rounded-2xl border border-[#E7E0D4]">
        <div className="space-y-4">
          <div className="flex gap-2">
            <button onClick={() => setNisabType('silver')} className={`px-3 py-1.5 rounded text-sm ${nisabType === 'silver' ? 'bg-[#14532D] text-white' : 'bg-white'}`}>
              Silver Nisab ($620)
            </button>
            <button onClick={() => setNisabType('gold')} className={`px-3 py-1.5 rounded text-sm ${nisabType === 'gold' ? 'bg-[#14532D] text-white' : 'bg-white'}`}>
              Gold Nisab ($7,400)
            </button>
          </div>
          {[
            ['Gold Value', goldValue, setGold],
            ['Silver Value', silverValue, setSilver],
            ['Cash & Bank Balances', cashAndBank, setCash],
            ['Investments & Shares', investmentsAndStocks, setInvestments],
            ['Money Owed to You (Receivables)', receivables, setReceivables],
            ['Short-Term Liabilities / Debts', shortTermLiabilities, setLiabilities],
          ].map(([label, val, setter]: any) => (
            <label key={label} className="block text-sm">
              <span className="text-[#1C1917] font-medium">{label} (USD)</span>
              <input
                type="number"
                min={0}
                value={val}
                onChange={(e) => setter(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D4] bg-white px-3 py-2"
              />
            </label>
          ))}
        </div>

        <div className="bg-white rounded-xl p-6 border border-[#E7E0D4] flex flex-col justify-between">
          <div className="space-y-3">
            <h2 className="font-serif text-2xl text-[#14532D]">Your Zakat Summary</h2>
            <p className="text-sm text-[#57534E]">Net Zakatable Wealth: <strong>${result.netZakatableWealth.toLocaleString()}</strong></p>
            <p className="text-sm text-[#57534E]">Nisab Threshold: <strong>${result.nisabThreshold.toLocaleString()}</strong></p>
            <div className="pt-4 border-t border-[#E7E0D4]">
              <p className="text-xs uppercase tracking-wider text-[#57534E]">Total Zakat Payable (2.5%)</p>
              <p className="text-4xl font-semibold text-[#14532D] mt-1">${result.zakatDue.toLocaleString()}</p>
            </div>
          </div>
          <button
            disabled={!result.isEligible}
            className="mt-6 w-full py-3 rounded-lg bg-[#D97706] hover:bg-[#B45309] disabled:opacity-40 text-white font-medium"
          >
            {result.isEligible ? `Add $${result.zakatDue} Zakat to Cart` : 'Below Nisab Threshold'}
          </button>
        </div>
      </div>
    </section>
  );
}
