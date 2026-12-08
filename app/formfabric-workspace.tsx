'use client';

import { useEffect, useState } from 'react';

const isLocal = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
const editorUrl = 'http://127.0.0.1:8280/';
const workbenchUrl = 'http://127.0.0.1:4184/?panel=pattern-seams';

export default function FormFabricWorkspace({ active, close, onGarment }: {
  active: boolean;
  close: () => void;
  onGarment: (file: File) => void;
}) {
  const [instance, setInstance] = useState<string | null>(null);
  const [connection, setConnection] = useState<'checking' | 'online' | 'offline'>('checking');

  useEffect(() => {
    if (!active || !isLocal) return;
    const controller = new AbortController();
    let timer = 0;
    const check = async () => {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]);
        const response = await fetch('/formfabric-health', { cache: 'no-store', signal });
        const info = response.ok ? await response.json() as { ok?: boolean; app?: string; instance?: number } : null;
        if (!controller.signal.aborted) {
          if (info?.ok && info.app === 'formfabric') {
            setInstance(String(info.instance ?? 'local'));
            setConnection('online');
          } else {
            setConnection('offline');
          }
        }
      } catch {
        if (!controller.signal.aborted) setConnection('offline');
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(check, 3000);
      }
    };
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [active]);

  if (!active && instance === null) return null;
  if (!isLocal) return (
    <section className="formfabric-workspace" aria-label="Pattern and seams">
      <header>
        <h2>Pattern &amp; seams</h2>
        <button type="button" onClick={close}>Close pattern &amp; seams</button>
      </header>
      <div className="formfabric-start">
        <p>Run Start-Workbench.cmd on Windows, then open the local editor in a new tab.</p>
        <a className="button button-ghost" href={workbenchUrl} target="_blank" rel="noopener">Open local Pattern &amp; seams</a>
      </div>
    </section>
  );
  const online = connection === 'online';
  return (
    <section className="formfabric-workspace" hidden={!active} aria-label="Pattern and seams">
      <header>
        <h2>Pattern &amp; seams · FormFabric</h2>
        <div>
          <label className="button button-ghost">
            Add GLB to Library
            <input className="visually-hidden" type="file" accept=".glb" onChange={event => {
              const file = event.target.files?.[0];
              if (file?.name.toLowerCase().endsWith('.glb')) onGarment(file);
              event.target.value = '';
            }} />
          </label>
          <button type="button" onClick={close}>Close pattern &amp; seams</button>
        </div>
      </header>
      {online && <p className="formfabric-import-hint">Export your garment as a GLB in FormFabric, then add it to the Library.</p>}
      {!online && <p role="status">{connection === 'offline' ? 'FormFabric is offline. This panel will reconnect when it starts.' : 'Connecting to FormFabric…'}</p>}
      {instance !== null && <iframe key={instance} hidden={!online} title="FormFabric garment editor" src={editorUrl} />}
    </section>
  );
}
