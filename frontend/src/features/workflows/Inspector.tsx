import { Link } from 'react-router';
import { useConnections, useMeta, usePrompt, usePrompts } from '@/api/queries';
import type { Branch, GraphNode, Issue, Row, StepConfig } from '@/api/types';
import { useUser } from '@/app/session';
import { Field, IconButton } from '@/ui';
import { cx } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { closesLoop, outOf } from '@/workflow/graph';
import { labelOf, OPERATORS, stepInfo } from '@/workflow/steps';
import { PlaceField } from './PlaceField';
import type { Drawing } from './useDrawing';

type Props = { node: GraphNode; drawing: Drawing; set: (config: Partial<StepConfig>, tag?: string) => void };

/** Everything about the selected step. Lines can be made here too, for the keyboard and for small screens. */
export function Inspector({ node, drawing, issues, onClose }: { node: GraphNode; drawing: Drawing; issues: Issue[]; onClose: () => void }) {
  const info = stepInfo(node.type);
  const set: Props['set'] = (config, tag) => drawing.edit(node.id, { config }, tag);

  return (
    <section aria-label={`Settings of ${labelOf(node)}`} className="grid max-h-full grid-rows-[auto_1fr] overflow-hidden rounded-plate border-2 border-track bg-sheet max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0">
      <header className="flex items-center gap-2 bg-track py-1.5 pl-3 pr-1 text-[#f4f6f0]">
        <Icon name={node.type} size={18} />
        <h2 className="min-w-0 flex-1 truncate text-lg">{info.name}</h2>
        {node.type !== 'start' && <IconButton icon="copy" small label="Duplicate step" className="text-inherit" onClick={() => drawing.duplicate(node.id)} />}
        <IconButton icon="trash" small label="Delete step" className="text-inherit" onClick={() => drawing.removeSteps([node.id])} />
        <IconButton icon="close" small label="Close settings" className="text-inherit" onClick={onClose} />
      </header>
      <div className="grid content-start gap-5 overflow-y-auto p-4" key={node.id}>
        {issues.length > 0 && <ul className="grid gap-1.5">{issues.map((i) => <li key={i.code + i.message} className={cx('rounded-plate px-3 py-2 text-[0.9375rem] font-medium', i.level === 'error' ? 'bg-bad-soft' : 'bg-wait-soft')}>{i.message}</li>)}</ul>}
        <Field label="Name on the board" hint={<>Later steps know it as <code>{node.id}</code>.</>}>{(p) => <input {...p} className="field" maxLength={80} value={node.label} placeholder={info.name} onChange={(e) => drawing.edit(node.id, { label: e.target.value }, 'label')} />}</Field>
        <Settings node={node} drawing={drawing} set={set} />
        {node.type !== 'result' && <Exits node={node} drawing={drawing} />}
      </div>
    </section>
  );
}

function Settings(props: Props) {
  const { node, drawing, set } = props;
  const c = node.config;
  const place = { graph: drawing.graph, node };
  const text = (key: string) => String(c[key] ?? '');

  switch (node.type) {
    case 'start':
      return <Rows title="Asked at the start" rows={c.fields ?? []} onChange={(fields, tag) => set({ fields }, tag)} add={{ name: '', type: 'text', required: false, sample: '' }} max={20} addLabel="Add a question">
        {(row, change) => (
          <>
            <div className="grid grid-cols-[1fr_7rem] gap-2">
              <NameInput row={row} change={change} />
              <select className="field" aria-label="Type" value={row.type ?? 'text'} onChange={(e) => change({ type: e.target.value as Row['type'] })}><option value="text">Text</option><option value="number">Number</option><option value="boolean">Yes or no</option></select>
            </div>
            <input className="field" aria-label="Example value" placeholder="Example, filled in for you when you run it" value={row.sample ?? ''} onChange={(e) => change({ sample: e.target.value })} />
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4.5 accent-ink" checked={row.required ?? false} onChange={(e) => change({ required: e.target.checked })} />Must be filled in</label>
          </>
        )}
      </Rows>;
    case 'ai':
      return <AiSettings {...props} />;
    case 'condition':
      return (
        <div className="grid gap-3">
          <PlaceField {...place} label="Look at" value={text('left')} onChange={(left) => set({ left }, 'left')} placeholder="Insert an answer" />
          <Field label="It">{(p) => <select {...p} className="field" value={text('operator')} onChange={(e) => set({ operator: e.target.value })}>{Object.entries(OPERATORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
          {!['is_empty', 'is_not_empty'].includes(text('operator')) && <PlaceField {...place} label="Compared with" value={text('right')} onChange={(right) => set({ right }, 'right')} hint="Capital letters make no difference." />}
        </div>
      );
    case 'http':
      return (
        <div className="grid gap-5">
          <div className="grid gap-3">
            <Field label="Method">{(p) => <select {...p} className="field" value={text('method')} onChange={(e) => set({ method: e.target.value })}>{['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => <option key={m}>{m}</option>)}</select>}</Field>
            <PlaceField {...place} label="Address" value={text('url')} onChange={(url) => set({ url }, 'url')} placeholder="https://" hint="Only public web addresses. Redirects are not followed." />
          </div>
          <ValueRows {...props} name="fields" title={text('method') === 'GET' ? 'Added to the address' : 'Sent as JSON'} addLabel="Add a value" />
          <ValueRows {...props} name="headers" title="Headers" addLabel="Add a header" free note="Do not put passwords or keys here. They would be saved as plain text in the workflow." />
          <Retries {...props} />
        </div>
      );
    case 'n8n':
      return <N8nSettings {...props} />;
    case 'text':
      return <PlaceField {...place} label="Text" rows={7} value={text('text')} onChange={(t) => set({ text: t }, 'text')} />;
    case 'wait':
      return <Field label="Seconds" hint="From 1 to 120. No worker is kept busy while it waits.">{(p) => <input {...p} type="number" min={1} max={120} className="field" value={text('seconds')} onChange={(e) => set({ seconds: e.target.value === '' ? '' : Number(e.target.value) }, 'seconds')} />}</Field>;
    case 'notify':
      return (
        <div className="grid gap-3">
          <PlaceField {...place} label="Title" value={text('title')} onChange={(title) => set({ title }, 'title')} />
          <PlaceField {...place} label="Message" rows={3} value={text('message')} onChange={(message) => set({ message }, 'message')} />
        </div>
      );
    case 'result':
      return <ValueRows {...props} name="fields" title="Given back" addLabel="Add a value" />;
  }
}

function AiSettings({ node, drawing, set }: Props) {
  const c = node.config;
  const user = useUser();
  const meta = useMeta();
  const library = usePrompts({ published: true });
  const promptId = c.prompt_id ? Number(c.prompt_id) : null;
  const prompt = usePrompt(promptId);
  const version = prompt.data?.versions?.find((v) => v.number === (Number(c.prompt_version) || prompt.data!.latest_version));
  const place = { graph: drawing.graph, node };
  const variables = new Map((c.variables ?? []).map((v) => [v.name, v.value ?? '']));

  return (
    <div className="grid gap-5">
      <div className="grid gap-3">
        <Field label="Question comes from">
          {(p) => (
            <select {...p} className="field" value={promptId ?? ''} onChange={(e) => set(e.target.value ? { prompt_id: Number(e.target.value), prompt_version: null, variables: [] } : { prompt_id: null, prompt_version: null, variables: [] })}>
              <option value="">This step</option>
              <optgroup label="Prompt library">{library.data?.data.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</optgroup>
              {promptId && !library.data?.data.some((x) => x.id === promptId) && <option value={promptId}>{prompt.data?.title ?? 'A prompt that is gone'}</option>}
            </select>
          )}
        </Field>
        {promptId ? prompt.data && (
          <>
            <Field label="Version" hint={c.prompt_version ? 'Stays on this version, whatever happens to the prompt.' : 'Always uses the newest published version.'}>
              {(p) => <select {...p} className="field" value={Number(c.prompt_version) || ''} onChange={(e) => set({ prompt_version: e.target.value ? Number(e.target.value) : null })}><option value="">Newest (now {prompt.data!.latest_version})</option>{prompt.data!.versions?.map((v) => <option key={v.number} value={v.number}>{v.number}{v.note && `: ${v.note}`}</option>)}</select>}
            </Field>
            {version && <p className="mono max-h-36 overflow-y-auto whitespace-pre-wrap rounded-plate bg-sheet-2 p-3">{version.body}</p>}
            {version?.places.map((name) => (
              <PlaceField key={name} {...place} label={`{{${name}}} is`} value={variables.get(name) ?? ''} placeholder="Insert an answer" onChange={(value) => set({ variables: version.places.map((n) => ({ name: n, value: n === name ? value : variables.get(n) ?? '' })) }, `var-${name}`)} />
            ))}
            <Link to={`/prompts/${promptId}`} className="text-[0.9375rem]">Open this prompt</Link>
          </>
        ) : (
          <>
            <PlaceField {...place} label="Question" rows={6} value={String(c.prompt ?? '')} onChange={(v) => set({ prompt: v }, 'prompt')} />
            <PlaceField {...place} label="Rules for the model" rows={2} value={String(c.system ?? '')} onChange={(v) => set({ system: v }, 'system')} hint="How it should behave, whatever the question is." />
          </>
        )}
      </div>

      <Field label="Answer as" hint={c.answer === 'fields' ? 'Later steps can use each field on its own.' : undefined}>
        {(p) => <select {...p} className="field" value={String(c.answer ?? 'text')} onChange={(e) => set({ answer: e.target.value, fields: e.target.value === 'fields' && !c.fields?.length ? [{ name: 'topic', type: 'choice', options: ['', ''] }] : c.fields })}><option value="text">Text</option><option value="fields">Named fields</option></select>}
      </Field>
      {c.answer === 'fields' && (
        <Rows title="Fields" rows={c.fields ?? []} onChange={(fields, tag) => set({ fields }, tag)} add={{ name: '', type: 'text' }} max={20} addLabel="Add a field">
          {(row, change) => (
            <>
              <div className="grid grid-cols-[1fr_7rem] gap-2">
                <NameInput row={row} change={change} />
                <select className="field" aria-label="Type" value={row.type ?? 'text'} onChange={(e) => change({ type: e.target.value as Row['type'], options: e.target.value === 'choice' ? row.options ?? ['', ''] : undefined })}><option value="text">Text</option><option value="number">Number</option><option value="boolean">Yes or no</option><option value="choice">Choice</option></select>
              </div>
              {row.type === 'choice' ? <input className="field" aria-label="Choices" placeholder="Choices, with commas between" defaultValue={(row.options ?? []).filter(Boolean).join(', ')} onChange={(e) => change({ options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean) })} />
                : <input className="field" aria-label="What goes in this field" placeholder="What goes in here" value={row.description ?? ''} onChange={(e) => change({ description: e.target.value })} />}
            </>
          )}
        </Rows>
      )}

      <details className="group">
        <summary className="cursor-pointer font-semibold">Model and limits</summary>
        <div className="mt-3 grid gap-3">
          <Field label="Model">{(p) => <select {...p} className="field" value={String(c.model ?? '')} onChange={(e) => set({ model: e.target.value })}><option value="">Your default ({user.settings.default_model})</option>{meta.data?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>}</Field>
          <Field label="Longest answer, in tokens" hint="A token is about four letters.">{(p) => <input {...p} type="number" min={16} max={4000} className="field" value={String(c.max_tokens ?? 800)} onChange={(e) => set({ max_tokens: Number(e.target.value) }, 'max')} />}</Field>
          <Retries node={node} drawing={drawing} set={set} />
        </div>
      </details>
    </div>
  );
}

function N8nSettings(props: Props) {
  const { node, set } = props;
  const connections = useConnections();
  return (
    <div className="grid gap-5">
      <Field label="Connection" hint={connections.data?.length === 0 ? <>You have none yet. <Link to="/settings">Add one in Settings</Link></> : 'The message is signed, so n8n can check who sent it.'}>
        {(p) => <select {...p} className="field" value={String(node.config.connection_id ?? '')} onChange={(e) => set({ connection_id: e.target.value ? Number(e.target.value) : null })}><option value="">Choose…</option>{connections.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
      </Field>
      <ValueRows {...props} name="fields" title="Sent to n8n" addLabel="Add a value" />
      <Retries {...props} />
    </div>
  );
}

function Retries({ node, set }: Props) {
  return (
    <Field label="If it fails for a moment" hint="Only problems that can pass, such as a busy server.">
      {(p) => <select {...p} className="field" value={Number(node.config.retries ?? 0)} onChange={(e) => set({ retries: Number(e.target.value) })}><option value={0}>Stop at once</option><option value={1}>Try 1 more time</option><option value={2}>Try 2 more times</option><option value={3}>Try 3 more times</option></select>}
    </Field>
  );
}

function ValueRows({ node, drawing, set, name, title, addLabel, free, note }: Props & { name: 'fields' | 'headers'; title: string; addLabel: string; free?: boolean; note?: string }) {
  return (
    <Rows title={title} note={note} rows={node.config[name] ?? []} onChange={(rows, tag) => set({ [name]: rows }, tag && `${name}-${tag}`)} add={{ name: '', value: '' }} max={20} addLabel={addLabel}>
      {(row, change) => (
        <>
          <NameInput row={row} change={change} free={free} />
          <PlaceField graph={drawing.graph} node={node} hideLabel label={`Value of ${row.name || 'this row'}`} value={row.value ?? ''} placeholder="Value" onChange={(value) => change({ value })} />
        </>
      )}
    </Rows>
  );
}

function NameInput({ row, change, free }: { row: Row; change: (patch: Partial<Row>) => void; free?: boolean }) {
  return <input className="field mono" aria-label="Name" placeholder="name" maxLength={free ? 80 : 40} value={row.name} onChange={(e) => change({ name: free ? e.target.value : e.target.value.replace(/\s+/g, '_') })} />;
}

function Rows({ title, note, rows, onChange, add, addLabel, max, children }: { title: string; note?: string; rows: Row[]; onChange: (rows: Row[], tag?: string) => void; add: Row; addLabel: string; max: number; children: (row: Row, change: (patch: Partial<Row>) => void) => React.ReactNode }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="label">{title}</legend>
      {note && <p className="hint">{note}</p>}
      {rows.map((row, i) => (
        // Rows have no id of their own. They are only added at the end or removed, so the index will do.
        <div key={`${i}/${rows.length}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-1 rounded-plate bg-sheet-2 p-2 pr-1">
          <div className="grid gap-2">{children(row, (patch) => onChange(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)), `row${i}`))}</div>
          <IconButton icon="close" small label={`Remove ${row.name || 'this row'}`} onClick={() => onChange(rows.filter((_, n) => n !== i))} />
        </div>
      ))}
      {rows.length < max && <button type="button" className="btn btn-small justify-self-start" onClick={() => onChange([...rows, { ...add }])}><Icon name="plus" size={14} />{addLabel}</button>}
    </fieldset>
  );
}

function Exits({ node, drawing }: { node: GraphNode; drawing: Drawing }) {
  const { graph } = drawing;
  const exits: Branch[] = node.type === 'condition' ? ['yes', 'no'] : [null];
  return (
    <fieldset className="grid gap-3 border-t border-line pt-4">
      <legend className="sr-only">Lines out of this step</legend>
      {exits.map((branch) => {
        const lines = outOf(graph, node.id).filter((e) => e.branch === branch);
        const free = graph.nodes.filter((n) => n.type !== 'start' && !lines.some((l) => l.target === n.id) && !closesLoop(graph, node.id, n.id));
        const title = branch ? `${branch === 'yes' ? 'Yes' : 'No'} leads to` : 'Leads to';
        return (
          <div key={branch ?? 'out'}>
            <p className="label">{title}</p>
            <ul className="mb-1.5 flex flex-wrap gap-1.5">
              {lines.map((l) => {
                const target = graph.nodes.find((n) => n.id === l.target);
                return <li key={l.id} className="tag pr-0">{target ? labelOf(target) : l.target}<button type="button" className="grid size-7 place-items-center hover:text-bad" aria-label={`Remove the line to ${target ? labelOf(target) : l.target}`} onClick={() => drawing.removeLine(l.id)}><Icon name="close" size={12} /></button></li>;
              })}
            </ul>
            {free.length > 0 && (
              <select className="field" aria-label={`${title}: add a line`} value="" onChange={(e) => drawing.connect({ source: node.id, target: e.target.value, sourceHandle: branch })}>
                <option value="">Add a line to…</option>
                {free.map((n) => <option key={n.id} value={n.id}>{labelOf(n)}</option>)}
              </select>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
