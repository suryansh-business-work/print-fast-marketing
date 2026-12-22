import { Fragment } from 'react';

/** Wraps every occurrence of the search words in <mark>. */
export default function Highlight({ text, query }: { text: string; query: string }) {
  const words = Array.from(new Set(query.trim().split(/\s+/).filter((w) => w.length > 0)))
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length || !text) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'ig'));
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <mark key={i} style={{ background: 'rgba(255, 214, 0, .45)', color: 'inherit', borderRadius: 2, padding: '0 1px' }}>{p}</mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}
