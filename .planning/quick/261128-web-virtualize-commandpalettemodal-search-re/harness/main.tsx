import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { CommandPaletteModal } from '/src/components/palette/CommandPaletteModal';
import { TaskPlannerDatabase } from '/src/db';
import { ThemeAppHolder } from '/src/components/ui';
import { AntdThemeAdapter } from '/src/workbench/AntdThemeAdapter';
import '/src/styles/workbench-tokens.css';

const db = new TaskPlannerDatabase('PaletteUATHarnessDB');

function seed() {
  const now = new Date().toISOString();
  const rows = Array.from({ length: 60 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    crId: 'cr-uat',
    name: `palettematch tác vụ ${i}`,
    status: 'Open' as const,
    progress: 0,
    priority: 'Medium' as const,
    estimateMinutes: 60,
    createdAt: now,
    updatedAt: now,
  }));
  return db.tasks.bulkPut(rows);
}

function Harness() {
  const [open, setOpen] = useState(true);
  const [ready, setReady] = useState(false);
  const [navigated, setNavigated] = useState('');

  useEffect(() => {
    seed().then(() => setReady(true));
  }, []);

  return (
    <AntdThemeAdapter>
      <ThemeAppHolder>
        <div className="harness-root">
          <button data-testid="open-palette" onClick={() => setOpen(true)}>Open palette</button>
          <div data-testid="navigated">{navigated}</div>
          {ready && (
            <CommandPaletteModal
              open={open}
              onClose={() => setOpen(false)}
              onNavigate={(view, ...rest) => setNavigated(JSON.stringify({ view, rest }))}
              db={db}
            />
          )}
        </div>
      </ThemeAppHolder>
    </AntdThemeAdapter>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(<Harness />);
