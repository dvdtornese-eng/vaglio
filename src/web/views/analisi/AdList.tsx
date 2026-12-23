import { useState } from 'react';
import type { Opportunity } from '../../../domain/types.ts';
import { employerName } from '../../sieve.ts';
import { Mark, SourceBadge } from '../../ui.tsx';

const FIRST = 10;

/** Gli annunci dietro a un numero, ognuno con il collegamento alla sua scheda. */
export function AdList({ ads }: { ads: { o: Opportunity; note?: string }[] }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="an-ads">
        {(all ? ads : ads.slice(0, FIRST)).map(({ o, note }) => (
          <li key={o.id}>
            <a href={`#/annuncio/${o.id}`}>{o.listing.title}</a>
            <span className="an-soft">{employerName(o)}</span>
            <span className="tags">
              <Mark group={o.assessment.group} />
              {note && <span className="tag">{note}</span>}
              <SourceBadge provider={o.listing.provider} />
            </span>
          </li>
        ))}
      </ul>
      {!all && ads.length > FIRST && <button type="button" className="small an-more" onClick={() => setAll(true)}>Mostra tutti ({ads.length})</button>}
    </>
  );
}
