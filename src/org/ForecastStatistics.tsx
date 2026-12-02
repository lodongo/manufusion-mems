// Statistical dashboard for one material (Inventory › material › Forecasting): the setup in force, demand and
// lead-time variability, forecast quality and bias, where the safety stock comes from, and the six textbook
// safety-stock formulas side by side. Display only: the levels are always recalculated on the server.
import type { ReactNode } from 'react';
import { Activity, Gauge, Scale, Settings2, Sigma, Timer } from 'lucide-react';
import { Card } from '../admin/kit';
import { METHODS, type ForecastResult, type ForecastSetup, type LeadTime, type LevelStats } from '../../backend/forecastModel';

const fmt = (n: number | null | undefined, digits = 1) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : Number(n.toFixed(digits)).toLocaleString());
const methodName = (code: string) => METHODS.find((m) => m.code === code)?.name ?? (code === 'auto' ? 'Automatic (best fit)' : code);
const PATTERN: Record<string, string> = { smooth: 'Smooth', erratic: 'Erratic', intermittent: 'Intermittent', lumpy: 'Lumpy', none: 'No demand' };
const SIGMA_SOURCE: Record<LevelStats['sigmaSource'], string> = { errors: 'forecast errors (RMSE)', errors_without_bias: 'forecast errors without bias', demand_spread: 'demand spread (fewer than 3 error points)' };
const SIGMA_L_SOURCE: Record<LevelStats['sigmaLeadSource'], string> = { orders: 'spread of actual purchase orders', percent: '% of lead time (fewer than 3 orders)', excluded_worst_case: 'not added: worst-case lead time already covers it' };
const DIST: Record<LevelStats['distribution'], string> = { normal: 'Normal', poisson: 'Poisson (slow demand)', negative_binomial: 'Negative binomial (lumpy demand)' };

function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'warn' }) {
    return (
        <div className={`min-w-0 rounded-xl border p-3 ${tone === 'warn' ? 'mems-warning' : 'border-line bg-page'}`}>
            <p className='text-xs text-muted'>{label}</p>
            <p className='break-words text-base font-bold tabular-nums text-ink'>{value}</p>
            {note && <p className='mt-0.5 text-xs text-muted'>{note}</p>}
        </div>
    );
}
function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
    return (
        <section className='space-y-2' aria-label={title}>
            <h3 className='flex items-center gap-2 text-sm font-semibold text-ink'>{icon}{title}</h3>
            {children}
        </section>
    );
}
/** Tracking signal on a −limit…+limit scale; outside the limit means a systematic bias. */
function TrackingGauge({ value, limit }: { value: number | null; limit: number }) {
    if (value === null) return <p className='text-xs text-muted'>Tracking signal needs at least 3 forecast errors.</p>;
    const span = limit * 2;
    const pos = Math.min(100, Math.max(0, ((value + span) / (span * 2)) * 100));
    const out = Math.abs(value) > limit;
    return (
        <div className='space-y-1'>
            <div className='relative h-3 rounded-full bg-page ring-1 ring-line' role='img' aria-label={`Tracking signal ${fmt(value, 2)}, limit ±${limit}${out ? ', outside the limit' : ', within the limit'}`}>
                <div className='absolute inset-y-0 rounded-full bg-brand/25' style={{ left: '25%', right: '25%' }} />
                <div className='absolute inset-y-0 w-px bg-line' style={{ left: '50%' }} />
                <div className={`absolute -top-1 h-5 w-1.5 -translate-x-1/2 rounded ${out ? 'bg-danger' : 'bg-brand'}`} style={{ left: pos + '%' }} />
            </div>
            <div className='flex justify-between text-[11px] text-muted'><span>Over-forecast −{span}</span><span>±{limit} limit</span><span>Under-forecast +{span}</span></div>
        </div>
    );
}

export function ForecastStatistics({ result, setup, lead }: { result: ForecastResult; setup: ForecastSetup; lead: LeadTime }) {
    const L = result.levels;
    const st = L.stats;
    if (!st) return null;
    const acc = result.accuracy;
    const cover = setup.ssCover?.[st.criticalityClass as keyof ForecastSetup['ssCover']] ?? { min: 0, max: 0 };
    const formulas = [...st.formulas, { id: 0, name: 'MEMS (applied)', value: L.safetyStock, basis: st.guardrail === 'none' ? 'z × √(P·σ² + d²·σL²)' + (st.distribution !== 'normal' ? ', count distribution' : '') : `statistical ${fmt(st.ssStatistical)} → ${st.guardrail}` }];
    const top = Math.max(1, ...formulas.map((f) => f.value ?? 0));
    const tsOut = st.trackingSignal !== null && Math.abs(st.trackingSignal) > st.trackingSignalLimit;
    return (
        <Card className='space-y-4'>
            <div>
                <p className='text-sm font-semibold text-ink'>Statistical dashboard</p>
                <p className='text-xs text-muted'>How this material's minimum and maximum are built: setup, variability, forecast quality and the safety-stock formulas compared. Comparison values are for review only and are never applied.</p>
            </div>

            <div className='grid grid-cols-2 gap-2 lg:grid-cols-4'>
                <Stat label='Service level → z' value={`${fmt(L.serviceLevel, 1)}% → ${fmt(L.z, 3)}`} note={`Criticality class ${st.criticalityClass === 'none' ? 'not assessed' : st.criticalityClass}`} />
                <Stat label='Demand per month (d)' value={fmt(L.demandPerMonth, 2)} note={st.biasCorrected ? `Forecast ${fmt(st.demandForecast, 2)} + bias ${fmt(st.biasPerMonth, 2)}` : 'Forecast average over the horizon'} tone={st.biasCorrected ? 'warn' : undefined} />
                <Stat label='Forecast error (σ) used' value={fmt(st.sigmaUsed, 2)} note={SIGMA_SOURCE[st.sigmaSource]} />
                <Stat label='Protection interval (P)' value={`${fmt(st.protectionMonths, 2)} months`} note={`${fmt(L.leadDays)} lead days${st.reviewDays ? ` + ${st.reviewDays} review days` : ''}`} />
                <Stat label='Lead-time spread (σL) used' value={`${fmt(st.sigmaLeadUsedDays)} days`} note={SIGMA_L_SOURCE[st.sigmaLeadSource]} />
                <Stat label='Safety stock' value={fmt(L.safetyStock, 2)} note={`${st.guardrail === 'floor' ? `Raised to ${cover.min}-day floor · ` : st.guardrail === 'cap' ? `Limited to ${cover.max}-day cap · ` : ''}${st.coverDaysOfSafetyStock !== null ? fmt(st.coverDaysOfSafetyStock) + ' days of cover' : 'no demand'}`} tone={st.guardrail !== 'none' ? 'warn' : undefined} />
                <Stat label='Minimum (reorder point)' value={fmt(L.minimumLevel, 2)} note={`Demand over P ${fmt(L.demandDuringLead, 2)} + safety stock`} />
                <Stat label='Maximum' value={fmt(L.maximumLevel, 2)} note={`Minimum + reorder quantity ${fmt(L.reorderQuantity, 2)}`} />
            </div>

            <Section icon={<Activity className='h-4 w-4 text-brand' aria-hidden='true' />} title='Demand and forecast quality'>
                <div className='grid grid-cols-2 gap-2 lg:grid-cols-4'>
                    <Stat label='Method' value={methodName(result.method)} note={`${result.requested === 'auto' ? 'Best of ' + result.candidates.length + ' by MASE' : 'Chosen in setup'} · ${acc.points} error points`} />
                    <Stat label='MAE · RMSE' value={`${fmt(acc.mae, 2)} · ${fmt(acc.rmse, 2)}`} note={`Error spread without bias ${fmt(st.errorSpread, 2)}`} />
                    <Stat label='MASE' value={fmt(acc.mase, 2)} note={acc.mase === null ? 'Needs varying demand' : acc.mase < 1 ? 'Beats the naive forecast' : 'No better than naive: review'} tone={acc.mase !== null && acc.mase >= 1 ? 'warn' : undefined} />
                    <Stat label='Bias per month' value={fmt(st.biasPerMonth, 2)} note={st.biasDirection === 'under' ? 'Actual above forecast' : st.biasDirection === 'over' ? 'Actual below forecast' : 'No bias'} tone={tsOut ? 'warn' : undefined} />
                    <Stat label='Demand pattern' value={PATTERN[result.pattern.pattern] ?? result.pattern.pattern} note={`ADI ${fmt(result.pattern.adi, 2)} · CV² ${fmt(result.pattern.cv2, 2)}`} />
                    <Stat label='Demand spread (σD)' value={fmt(st.demandSpread, 2)} note='Standard deviation of monthly demand' />
                    <Stat label='Trend' value={result.trend.direction === 'stable' ? 'Stable' : `${result.trend.direction === 'increasing' ? 'Rising' : 'Falling'} ${fmt(result.trend.pctPerMonth, 1)}%/month`} note={`t ${fmt(result.trend.t, 2)}${result.seasonal ? ' · seasonal indices on' : ''}`} />
                    <Stat label='History' value={`${result.historyMonths} months`} note={`${result.outliers.length} unusual month${result.outliers.length === 1 ? '' : 's'} capped${result.sufficient ? '' : ' · below minimum history'}`} tone={result.sufficient ? undefined : 'warn'} />
                </div>
                <p className='text-xs text-muted'>Tracking signal (cumulative error ÷ MAE): {fmt(st.trackingSignal, 2)}{tsOut ? ` — outside ±${st.trackingSignalLimit}: systematic bias${st.biasCorrected ? ', added to demand' : ''}` : ''}</p>
                <TrackingGauge value={st.trackingSignal} limit={st.trackingSignalLimit} />
            </Section>

            <Section icon={<Timer className='h-4 w-4 text-brand' aria-hidden='true' />} title='Lead time'>
                <div className='grid grid-cols-2 gap-2 lg:grid-cols-4'>
                    <Stat label='Used (external + internal)' value={`${fmt(L.externalLeadDays)} + ${fmt(L.internalLeadDays)} days`} note={`${setup.leadTimeStatistic === 'worst' ? 'Worst case' : setup.leadTimeStatistic === 'best' ? 'Best case' : 'Average'} · ${lead.externalSource === 'actual' ? lead.externalSamples + ' orders' : lead.externalSource === 'material' ? 'material setting' : 'not recorded'}`} />
                    <Stat label='External range' value={lead.external.average === null ? 'No orders' : `${fmt(lead.external.best)}–${fmt(lead.external.worst)} days`} note={lead.external.average === null ? undefined : `Average ${fmt(lead.external.average)}`} />
                    <Stat label='Measured spread' value={st.sigmaLeadMeasuredDays === null ? '—' : `${fmt(st.sigmaLeadMeasuredDays)} days`} note={st.sigmaLeadMeasuredDays === null ? `Fewer than 3 orders: ${setup.leadTimeVariabilityPct}% of lead time` : 'Standard deviation of order lead times'} />
                    <Stat label='Review period' value={st.reviewDays ? `${st.reviewDays} days` : 'Continuous'} note={st.reviewDays ? 'RP15 periodic review' : 'Replenishment re-plans on every movement'} />
                </div>
            </Section>

            <Section icon={<Sigma className='h-4 w-4 text-brand' aria-hidden='true' />} title='Where the safety stock comes from'>
                <p className='break-words text-xs tabular-nums text-ink'>SS = z × √(P·σ² + d²·σL²) = {fmt(L.z, 3)} × √({fmt(st.demandTerm, 2)} + {fmt(st.leadTerm, 2)}) = {fmt(st.ssStatistical, 2)}{st.distribution !== 'normal' ? ` · ${DIST[st.distribution]} used` : ''}</p>
                <div className='flex h-6 overflow-hidden rounded-lg ring-1 ring-line' role='img' aria-label={`Demand variability ${fmt(st.demandSharePct, 0)}%, lead-time variability ${fmt(st.leadSharePct, 0)}% of the variance`}>
                    <div className='flex items-center justify-center bg-brand text-[11px] font-semibold text-onbrand' style={{ width: st.demandSharePct + '%' }}>{st.demandSharePct >= 18 ? `Demand ${fmt(st.demandSharePct, 0)}%` : ''}</div>
                    <div className='flex items-center justify-center bg-page text-[11px] font-semibold text-ink' style={{ width: st.leadSharePct + '%' }}>{st.leadSharePct >= 18 ? `Lead time ${fmt(st.leadSharePct, 0)}%` : ''}</div>
                </div>
                <p className='text-xs text-muted'>{st.leadSharePct > 60 ? 'Lead-time variability drives this safety stock: more reliable deliveries cut it most.' : st.demandSharePct > 60 ? 'Demand or forecast variability drives this safety stock: a better forecast cuts it most.' : 'Demand and lead-time variability both matter.'} Distribution: {DIST[st.distribution]}.</p>
            </Section>

            <Section icon={<Scale className='h-4 w-4 text-brand' aria-hidden='true' />} title='Six safety-stock formulas for this material'>
                <ul className='space-y-1.5'>
                    {formulas.map((f) => (
                        <li key={f.id} className='grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs sm:grid-cols-[14rem_1fr_6rem]'>
                            <span className={`truncate ${f.id === 0 ? 'font-bold text-ink' : 'text-soft'}`} title={f.basis}>{f.id ? `${f.id}. ` : ''}{f.name}</span>
                            <span className='h-3 rounded-full bg-page ring-1 ring-line'>{f.value !== null && <span className={`block h-full rounded-full ${f.id === 0 ? 'bg-brand' : 'bg-muted/60'}`} style={{ width: Math.max(2, (f.value / top) * 100) + '%' }} />}</span>
                            <span className={`text-right tabular-nums ${f.id === 0 ? 'font-bold text-ink' : 'text-ink'}`}>{f.value === null ? 'n/a' : fmt(f.value, 1)}</span>
                        </li>
                    ))}
                </ul>
                <p className='text-xs text-muted'>1 days of cover (class floor) · 2 max demand × max lead time − average · 3 demand only · 4 lead time only · 5 demand and lead time with demand spread · 6 forecast error only. MEMS uses 5 with forecast error (6) in place of demand spread, over the protection interval.</p>
            </Section>

            <Section icon={<Settings2 className='h-4 w-4 text-brand' aria-hidden='true' />} title='Setup in force'>
                <dl className='grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2'>
                    {[
                        ['Forecast method', methodName(setup.method) + ` · ${setup.pastMonths} months back, ${setup.futureMonths} ahead`],
                        ['Unusual months', setup.excludeOutliers ? `Capped beyond robust z ${setup.outlierZ}` : 'Not capped'],
                        ['Service levels A/B/C/D/none', `${setup.serviceLevels.A}/${setup.serviceLevels.B}/${setup.serviceLevels.C}/${setup.serviceLevels.D}/${setup.serviceLevels.none}%`],
                        ['Lead time statistic', `${setup.leadTimeStatistic} · ${setup.leadTimeLookbackMonths} months look-back · ≥${setup.leadTimeMinSamples} orders`],
                        ['Lead-time variability fallback', `${setup.leadTimeVariabilityPct}% of lead time`],
                        ['Distribution', setup.distribution === 'auto' ? 'Auto (count model for slow demand)' : 'Normal'],
                        ['Bias handling', setup.biasCorrection ? `On · tracking signal limit ±${setup.trackingSignalLimit}` : 'Off (σ = RMSE)'],
                        ['Safety stock floor / cap (this class)', `${cover.min ? cover.min + ' days' : 'none'} / ${cover.max ? cover.max + ' days' : 'none'}`],
                        ['Reorder quantity', setup.roqMethod === 'eoq' ? `EOQ · order cost ${setup.orderingCost} · holding ${setup.holdingPct}%` : `Cover ${setup.coverDays} days`],
                        ['Insurance spares', setup.insuranceClasses.length ? `Classes ${setup.insuranceClasses.join(', ')} keep ≥ ${setup.insuranceMinQty}` : 'None'],
                    ].map(([k, v]) => (
                        <div key={k} className='flex justify-between gap-3 border-b border-line py-1'>
                            <dt className='text-muted'>{k}</dt>
                            <dd className='text-right text-ink'>{v}</dd>
                        </div>
                    ))}
                </dl>
            </Section>
            <p className='flex items-center gap-1.5 text-[11px] text-muted'><Gauge className='h-3.5 w-3.5' aria-hidden='true' />Live preview with the current inputs; proposed levels are recalculated on the server from the posted journal.</p>
        </Card>
    );
}
