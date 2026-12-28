import { useState } from 'react';
import { useParams } from 'react-router';
import { api } from '@/api/client';
import { useChange, useHook, useWorkflow } from '@/api/queries';
import type { Hook } from '@/api/types';
import { Check, CopyBox, Dialog, Loading, PageHead, Problem } from '@/ui';
import { ago } from '@/ui/format';
import { useToast } from '@/ui/toast';
import { WorkflowTabs } from './WorkflowTabs';

const script = (url: string, fields: string[]) => `// Node.js 20 or newer. In n8n the Crypto node makes the signature (HMAC, SHA256, hex) and the
// HTTP Request node sends it.
import { createHmac, randomUUID } from 'node:crypto';

const secret = process.env.DASHBOARD_WEBHOOK_SECRET;
const body = JSON.stringify(${JSON.stringify(Object.fromEntries(fields.map((f) => [f, '…'])))});
const time = Math.floor(Date.now() / 1000).toString();
const signature = 'sha256=' + createHmac('sha256', secret).update(time + '.' + body).digest('hex');

const answer = await fetch('${url}', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Timestamp': time,
    'X-Signature': signature,
    'X-Delivery-Id': randomUUID(), // the same id twice starts one run
  },
  body,
});
console.log(answer.status, await answer.json());`;

export function WebhookPage() {
  const id = Number(useParams().id);
  const workflow = useWorkflow(id);
  const hook = useHook(id);
  const toast = useToast();
  const [secret, setSecret] = useState<string | null>(null);
  const [asking, setAsking] = useState<'new' | 'remove' | null>(null);
  const touches = ['workflow', 'workflows'];
  const make = useChange(() => api<{ data: Hook }>('POST', `/workflows/${id}/hook`), touches);
  const turn = useChange((enabled: boolean) => api('PATCH', `/workflows/${id}/hook`, { enabled }), touches);
  const remove = useChange(() => api('DELETE', `/workflows/${id}/hook`), touches);

  const create = () => make.mutate(undefined, { onSuccess: (r) => setSecret(r.data.secret!), onError: toast.fail, onSettled: () => setAsking(null) });
  const fields = workflow.data?.data.graph.nodes.find((n) => n.type === 'start')?.config.fields?.map((f) => f.name) ?? [];

  return (
    <>
      <PageHead title={workflow.data?.data.name ?? '…'} />
      <div className="mb-6 border-b-2 border-track"><WorkflowTabs id={id} /></div>
      {hook.error && <Problem error={hook.error} retry={() => hook.refetch()} />}
      {hook.isPending && <Loading rows={2} />}
      {hook.data === null && (
        <div className="sheet grid justify-items-start gap-4 p-6">
          <h2>Let another program start this workflow</h2>
          <p className="max-w-[64ch]">A webhook is an address that n8n, a form or your own code can call. Every message has to be signed with a secret, so knowing the address is not enough.</p>
          <button type="button" className="btn btn-press" disabled={make.isPending} onClick={create}>Make a webhook</button>
        </div>
      )}
      {hook.data && (
        <div className="grid gap-6">
          <section className="sheet grid gap-5 p-6">
            <div><h2 className="mb-2">Address</h2><CopyBox label="Webhook address" text={hook.data.url} /></div>
            <Check label="Accept messages" hint={hook.data.last_used_at ? `Last message ${ago(hook.data.last_used_at)}.` : 'No message has arrived yet.'} checked={hook.data.enabled} onChange={(e) => turn.mutate(e.target.checked, { onError: toast.fail })} />
            <div className="flex flex-wrap gap-2"><button type="button" className="btn" onClick={() => setAsking('new')}>New secret</button><button type="button" className="btn btn-bad" onClick={() => setAsking('remove')}>Remove webhook</button></div>
          </section>
          <section className="sheet grid gap-3 p-6">
            <h2>How to call it</h2>
            <p className="max-w-[68ch]">Send the fields of the Start step as JSON{fields.length > 0 && <>: {fields.map((f, i) => <span key={f}>{i > 0 && ', '}<code>{f}</code></span>)}</>}. A message older than five minutes is refused, and the same delivery id never starts a second run.</p>
            <pre className="overflow-x-auto rounded-plate bg-track p-4 text-[#edf1ea]" tabIndex={0}>{script(hook.data.url, fields)}</pre>
          </section>
        </div>
      )}

      <Dialog open={secret !== null} onClose={() => setSecret(null)} title="Copy the secret now">
        <p className="mb-3">It is stored encrypted and will not be shown again. If it gets lost, make a new one.</p>
        <CopyBox label="Webhook secret" text={secret ?? ''} />
        <div className="mt-5 flex justify-end"><button type="button" className="btn btn-press" onClick={() => setSecret(null)}>I have it</button></div>
      </Dialog>
      <Dialog open={asking !== null} onClose={() => setAsking(null)} title={asking === 'new' ? 'Make a new secret?' : 'Remove the webhook?'}>
        <p>{asking === 'new' ? 'The old secret stops working at once. Programs that use it need the new one.' : 'Programs that call this address will get an error. A new webhook will have a different address.'}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => setAsking(null)}>Cancel</button>
          {asking === 'new' ? <button type="button" className="btn btn-press" onClick={create}>Make a new secret</button>
            : <button type="button" className="btn btn-bad" onClick={() => remove.mutate(undefined, { onSuccess: () => toast.say('Webhook removed'), onError: toast.fail, onSettled: () => setAsking(null) })}>Remove</button>}
        </div>
      </Dialog>
    </>
  );
}
