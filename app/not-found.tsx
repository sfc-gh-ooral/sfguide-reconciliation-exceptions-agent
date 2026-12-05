import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="card p-6 max-w-xl">
      <h1 className="page-title">Page not found</h1>
      <p className="text-sm text-2 mt-2">That address is not part of this example. The overview and the exception queue are the best places to start.</p>
      <div className="flex gap-2 flex-wrap mt-4">
        <Link href="/" className="btn btn-primary no-underline">Overview</Link>
        <Link href="/queue" className="btn no-underline">Exception queue</Link>
      </div>
    </div>
  );
}
