'use client';

import { useState } from 'react';

async function compressImageClientSide(file: File, maxWidth = 1280, quality = 0.78): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', quality));
  return new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' });
}

export default function MobileFieldProofPage() {
  const [fulfillmentId, setFulfillmentId] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [uploading, setUploading] = useState(false);

  const captureGps = () => {
    navigator.geolocation?.getCurrentPosition(
      (pos) => setCoords({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }),
      () => setStatusMsg('GPS permission denied')
    );
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !fulfillmentId) return;
    setUploading(true);
    setStatusMsg('Compressing media for mobile upload...');
    try {
      const form = new FormData();
      for (const f of files) {
        const compressed = await compressImageClientSide(f);
        form.append('media', compressed);
      }
      const token = localStorage.getItem('act_admin_token') || '';
      const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
      if (coords) {
        await fetch(`${api}/api/v1/admin/fulfillments/${fulfillmentId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ geoLat: coords.lat, geoLng: coords.lng }),
        });
      }
      const res = await fetch(`${api}/api/v1/admin/fulfillments/${fulfillmentId}/proof`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!res.ok) throw new Error('Upload failed');
      setStatusMsg('Proof uploaded & marked EXECUTED.');
    } catch (err: any) {
      setStatusMsg(err.message || 'Upload error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-5 bg-white p-6 rounded-xl border border-slate-200">
      <h1 className="text-lg font-semibold text-[#14532D]">Field Proof Uploader (Mobile PWA)</h1>
      <input
        placeholder="Fulfillment ID"
        value={fulfillmentId}
        onChange={(e) => setFulfillmentId(e.target.value)}
        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
      />
      <button onClick={captureGps} className="w-full py-2.5 rounded-lg bg-slate-100 text-slate-800 text-sm font-medium">
        {coords ? `GPS Locked: ${coords.lat}, ${coords.lng}` : 'Capture One-Tap GPS Location'}
      </button>
      <label className="block w-full py-3 text-center rounded-lg bg-[#14532D] text-white text-sm font-medium cursor-pointer">
        {uploading ? 'Uploading...' : 'Select / Capture Proof Photo or Video'}
        <input type="file" accept="image/*,video/*" multiple capture="environment" onChange={handleUpload} className="hidden" />
      </label>
      {statusMsg && <p className="text-xs text-slate-600">{statusMsg}</p>}
    </div>
  );
}
