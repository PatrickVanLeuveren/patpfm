import { useRef, useState } from 'react';
import type { Receipt } from '@patpfm/api-contract';
import { api, day, dayOf } from './api';

/** The longest side of the photo that is kept, and how large it may be. */
const MAX_SIDE = 1600;
const MAX_BYTES = 800 * 1024;

/** How many bytes a `data:` address with base64 stands for. */
const bytesOf = (address: string) => Math.floor(((address.length - address.indexOf(',') - 1) * 3) / 4);

/**
 * Makes a photo small enough to keep: the longest side at most 1600 pixels, as JPEG, and a step
 * lower in quality until it fits. A phone photo of several megabytes becomes a few hundred kilobytes.
 */
async function smaller(file: File): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error('That file is not a photo the app can read');
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('This browser cannot read the photo');
  // White behind it: a picture with see-through parts would turn black as JPEG.
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    const address = canvas.toDataURL('image/jpeg', quality);
    if (bytesOf(address) <= MAX_BYTES) return address;
  }
  throw new Error('The photo stays too large; try one with less in it');
}

/**
 * The photo of the receipt on the page of a transaction: take or choose one, see it, replace or
 * remove it. Loaded only when the transaction has one.
 */
export function ReceiptCard({ id, has, reload }: { id: string; has: boolean; reload: () => void }) {
  const [photo, setPhoto] = useState<Receipt | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  // A browser does not open a `data:` address as a page, so the photo grows where it is.
  const [large, setLarge] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  if (has && !asked) {
    setAsked(true);
    api<Receipt>(`/transactions/${id}/receipt`)
      .then(setPhoto)
      .catch((e: Error) => setError(e.message));
  }
  const chosen = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      setPhoto(
        await api<Receipt>(`/transactions/${id}/receipt`, { method: 'PUT', body: { image: await smaller(file) } }),
      );
      setAsked(true);
      reload();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'That file is not a photo the app can read');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const remove = () =>
    confirm('Remove the photo of this receipt?') &&
    api(`/transactions/${id}/receipt`, { method: 'DELETE' })
      .then(() => {
        setPhoto(null);
        reload();
      })
      .catch((e: Error) => setError(e.message));
  const added = photo ? dayOf(new Date(photo.addedAt)) : '';
  return (
    <section className="card receipt-card" data-receipt={photo ? 'kept' : 'none'}>
      <h2>Receipt</h2>
      {photo ? (
        <button
          className="receipt-open"
          title={large ? 'Make it smaller' : 'See it large'}
          aria-pressed={large}
          onClick={() => setLarge(!large)}
        >
          <img
            className={large ? 'receipt-photo large' : 'receipt-photo'}
            src={photo.image}
            alt="Photo of the receipt"
          />
        </button>
      ) : (
        <p className="muted small">
          Keep a photo of the receipt with this payment: for a warranty, to bring something back, or to know later what
          it was.
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label="Photo of the receipt"
        onChange={(e) => chosen(e.target.files?.[0])}
      />
      <div className="row">
        <button disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Keeping it…' : photo ? 'Replace the photo' : 'Add a photo'}
        </button>
        {photo && (
          <button className="link" onClick={remove}>
            Remove
          </button>
        )}
      </div>
      {photo && (
        <p className="muted small">
          {Math.round(photo.bytes / 1024)} KB, added {day(added)} {added.slice(0, 4)}
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
