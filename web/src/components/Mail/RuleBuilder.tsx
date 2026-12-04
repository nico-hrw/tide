'use client';

import React from 'react';
import { Plus, X } from 'lucide-react';
import type { MailExpr, MailField, MailMatch } from '@/lib/mailApi';
import { FIELD_LABELS, FIELD_ORDER, GROUP_LABELS, MATCH_LABELS, TEXT_MATCHES, TIME_MATCHES, defaultTimeValue, isBoolField, isDayCountMatch, isTimeField, newCondition } from '@/lib/mailRules';

/**
 * Baut den Regelbaum: WENN (x UND y) ODER NICHT z. Jede Bedingung und jede Gruppe kann mit „NICHT“ umgedreht
 * werden; Gruppen verbinden ihre Einträge mit UND, ODER oder ENTWEDER … ODER und lassen sich schachteln.
 */

const control = 'rounded-lg border border-t2-line bg-t2-surface px-2 py-1 text-xs text-t2-ink outline-none focus:border-t2-ink-3';
const fieldSelect = `${control} w-[170px] truncate`;
const matchSelect = `${control} w-[118px]`;
const MAX_DEPTH = 5;

interface NodeProps {
    node: MailExpr;
    onChange: (next: MailExpr) => void;
    onRemove?: () => void;
    depth: number;
}

function ConditionRow({ node, onChange, onRemove }: Omit<NodeProps, 'depth'>) {
    const field = node.field ?? 'from';
    const bool = isBoolField(field);
    const time = isTimeField(field);
    const timeMatch = TIME_MATCHES.includes(node.match as never) ? node.match ?? 'within_days' : 'within_days';
    const set = (patch: Partial<MailExpr>) => onChange({ ...node, ...patch });
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <select
                aria-label="Feld"
                className={fieldSelect}
                value={field}
                onChange={(e) => {
                    const next = e.target.value as MailField;
                    if (isTimeField(next)) { set({ field: next, match: 'within_days', value: defaultTimeValue('within_days') }); return; }
                    const wasSpecial = bool || time;
                    set({ field: next, match: isBoolField(next) ? 'equals' : wasSpecial ? 'contains' : node.match ?? 'contains', value: isBoolField(next) ? 'true' : wasSpecial ? '' : node.value });
                }}
            >
                {FIELD_ORDER.map((f) => (
                    <option key={f} value={f}>{FIELD_LABELS[f]}</option>
                ))}
            </select>
            {time ? (
                <>
                    <select aria-label="Zeitvergleich" className={matchSelect} value={timeMatch} onChange={(e) => set({ match: e.target.value as MailMatch, value: defaultTimeValue(e.target.value as MailMatch) })}>
                        {TIME_MATCHES.map((m) => (
                            <option key={m} value={m}>{MATCH_LABELS[m]}</option>
                        ))}
                    </select>
                    {isDayCountMatch(timeMatch) ? (
                        <>
                            <input aria-label="Anzahl Tage" type="number" min={1} max={3650} className={`${control} w-[70px]`} value={node.value ?? ''} onChange={(e) => set({ value: e.target.value })} />
                            <span className="text-xs text-t2-ink-2">Tagen</span>
                        </>
                    ) : timeMatch === 'between' ? (
                        <>
                            <input aria-label="Von Datum" type="date" className={control} value={(node.value ?? '').split('..')[0] ?? ''} onChange={(e) => set({ value: `${e.target.value}..${(node.value ?? '').split('..')[1] ?? e.target.value}` })} />
                            <span className="text-xs text-t2-ink-2">und</span>
                            <input aria-label="Bis Datum" type="date" className={control} value={(node.value ?? '').split('..')[1] ?? ''} onChange={(e) => set({ value: `${(node.value ?? '').split('..')[0] ?? e.target.value}..${e.target.value}` })} />
                        </>
                    ) : (
                        <input aria-label="Datum" type="date" className={control} value={node.value ?? ''} onChange={(e) => set({ value: e.target.value })} />
                    )}
                </>
            ) : bool ? (
                <select aria-label="Wert" className={control} value={(node.value ?? 'true').toLowerCase() === 'false' ? 'false' : 'true'} onChange={(e) => set({ value: e.target.value })}>
                    <option value="true">ja</option>
                    <option value="false">nein</option>
                </select>
            ) : (
                <>
                    <select aria-label="Vergleich" className={matchSelect} value={node.match ?? 'contains'} onChange={(e) => set({ match: e.target.value as MailMatch })}>
                        {TEXT_MATCHES.map((m) => (
                            <option key={m} value={m}>{MATCH_LABELS[m]}</option>
                        ))}
                    </select>
                    <input
                        aria-label="Suchbegriff"
                        className={`${control} min-w-[110px] flex-1 ${node.match === 'regex' ? 'font-mono' : ''}`}
                        value={node.value ?? ''}
                        placeholder={node.match === 'regex' ? 'z. B. klausur|pr(ü|ue)fung' : 'Begriff'}
                        onChange={(e) => set({ value: e.target.value })}
                    />
                    <button
                        type="button"
                        title={node.case_sensitive ? 'Groß-/Kleinschreibung beachten (an)' : 'Groß-/Kleinschreibung beachten'}
                        aria-pressed={Boolean(node.case_sensitive)}
                        onClick={() => set({ case_sensitive: !node.case_sensitive })}
                        className={`rounded-lg border px-1.5 py-1 text-[11px] font-semibold cursor-pointer ${node.case_sensitive ? 'border-t2-ink bg-t2-ink text-t2-surface' : 'border-t2-line text-t2-ink-3 hover:bg-t2-hover'}`}
                    >
                        Aa
                    </button>
                </>
            )}
            {onRemove && (
                <button type="button" aria-label="Bedingung entfernen" onClick={onRemove} className="rounded p-1 text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer">
                    <X size={13} />
                </button>
            )}
        </div>
    );
}

function GroupBox({ node, onChange, depth }: { node: MailExpr; onChange: (next: MailExpr) => void; depth: number }) {
    const kids = node.children ?? [];
    const setKids = (children: MailExpr[]) => onChange({ ...node, children });
    return (
        <div className="space-y-2 rounded-xl border border-t2-line-soft bg-t2-sub/60 p-2.5">
            <div className="flex items-center gap-2 text-xs text-t2-ink-2">
                <span>Verbinden mit</span>
                <select aria-label="Verknüpfung" className={control} value={node.op} onChange={(e) => onChange({ ...node, op: e.target.value as 'and' | 'or' | 'xor' })}>
                    {(Object.keys(GROUP_LABELS) as (keyof typeof GROUP_LABELS)[]).map((op) => (
                        <option key={op} value={op}>{GROUP_LABELS[op]}</option>
                    ))}
                </select>
                {node.op === 'xor' && <span className="text-t2-ink-3">genau einer trifft zu</span>}
            </div>
            {kids.map((kid, i) => (
                <NodeEditor
                    key={i}
                    node={kid}
                    depth={depth + 1}
                    onChange={(next) => setKids(kids.map((k, j) => (j === i ? next : k)))}
                    onRemove={kids.length > 1 || depth > 0 ? () => setKids(kids.filter((_, j) => j !== i)) : undefined}
                />
            ))}
            <div className="flex gap-2 pt-0.5">
                <button type="button" onClick={() => setKids([...kids, newCondition()])} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer">
                    <Plus size={12} /> Bedingung
                </button>
                {depth < MAX_DEPTH && (
                    <button type="button" onClick={() => setKids([...kids, { op: 'or', children: [newCondition(), newCondition()] }])} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-t2-ink-2 hover:bg-t2-hover hover:text-t2-ink cursor-pointer">
                        <Plus size={12} /> Gruppe
                    </button>
                )}
            </div>
        </div>
    );
}

/** Ein Eintrag im Baum: Bedingung oder Gruppe, mit „NICHT“-Schalter. */
export function NodeEditor({ node, onChange, onRemove, depth }: NodeProps) {
    const negated = node.op === 'not';
    const inner: MailExpr = negated ? node.children?.[0] ?? newCondition() : node;
    const setInner = (next: MailExpr) => onChange(negated ? { op: 'not', children: [next] } : next);
    const toggleNot = () => onChange(negated ? inner : { op: 'not', children: [inner] });
    return (
        <div className="flex items-start gap-2">
            <button
                type="button"
                title="Bedingung umkehren (NICHT)"
                aria-pressed={negated}
                onClick={toggleNot}
                className={`mt-0.5 shrink-0 rounded-lg border px-1.5 py-1 text-[11px] font-bold tracking-wide cursor-pointer ${negated ? 'border-t2-ink bg-t2-ink text-t2-surface' : 'border-t2-line text-t2-ink-3 hover:bg-t2-hover'}`}
            >
                NICHT
            </button>
            <div className="min-w-0 flex-1">
                {inner.op === 'match' ? (
                    <ConditionRow node={inner} onChange={setInner} onRemove={onRemove} />
                ) : inner.op === 'not' ? (
                    <NodeEditor node={inner} depth={depth} onChange={setInner} onRemove={onRemove} />
                ) : (
                    <div className="flex items-start gap-1">
                        <div className="min-w-0 flex-1"><GroupBox node={inner} depth={depth} onChange={setInner} /></div>
                        {onRemove && (
                            <button type="button" aria-label="Gruppe entfernen" onClick={onRemove} className="rounded p-1 text-t2-ink-3 hover:bg-t2-hover hover:text-t2-ink cursor-pointer">
                                <X size={13} />
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

export default function RuleBuilder({ value, onChange }: { value: MailExpr; onChange: (next: MailExpr) => void }) {
    const root: MailExpr = value.op === 'match' || value.op === 'not' ? { op: 'and', children: [value] } : value;
    return <GroupBox node={root} depth={0} onChange={onChange} />;
}
