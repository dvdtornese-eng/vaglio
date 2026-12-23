// Il contenuto di un riquadro. Titolo, cornice e strumenti li disegna la pagina Oggi.
import type { ReactNode } from 'react';
import type { Widget } from '../../domain/prefs.ts';
import { useApp } from '../store.tsx';
import { Clarify, Confirmed, CustomList, Summary, Updates } from './Announcements.tsx';
import { Chart, Discards } from './Chart.tsx';
import { Note } from './Note.tsx';
import { Numbers } from './Numbers.tsx';
import { TodoList } from './Todo.tsx';
import { Applications, Commutes, SearchStatus } from './Tracking.tsx';

function Body({ widget }: { widget: Widget }): ReactNode {
  switch (widget.type) {
    case 'riepilogo': return <Summary />;
    case 'numeri': return <Numbers widget={widget} />;
    case 'daFare': return <TodoList widget={widget} />;
    case 'confermate': return <Confirmed widget={widget} />;
    case 'chiarire': return <Clarify widget={widget} />;
    case 'elenco': return <CustomList widget={widget} />;
    case 'grafico': return <Chart widget={widget} />;
    case 'aggiornamenti': return <Updates widget={widget} />;
    case 'candidature': return <Applications widget={widget} />;
    case 'ricerca': return <SearchStatus widget={widget} />;
    case 'scarti': return <Discards widget={widget} />;
    case 'tragitti': return <Commutes widget={widget} />;
    case 'nota': return <Note widget={widget} />;
  }
}

export function WidgetBody({ widget }: { widget: Widget }) {
  const app = useApp();
  // viste copiate hanno riquadri con lo stesso id: ognuna riparte dal proprio stato
  return <div className="w-body" key={`${app.prefs.activeView}:${widget.id}`}><Body widget={widget} /></div>;
}
