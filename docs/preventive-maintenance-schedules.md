# Preventive Maintenance Schedules — accepted decisions and release gates (2026-12-05)
Develop only. Phase 1 is configuration, not execution. No scheduler, safety bypass, or work order creation is active.
- Q1: calendar, completion, call-date and tolerance/shift-factor frequency policy; fixed calendar default.
- Q2/Q10: weekly only, configured first weekday, inherited policies with authorized overrides; 7 calendar days; maturity before preceding week end; automatic/manual stored; neither mode may call before maturity.
- Q3: configurable grouping by equipment/assembly, discipline, activity, frequency, state, work group, shift and task; retain individual occurrences.
- Q4: hierarchical calendar units; reject 48 calendar hours, use days; separate operating hours, shifts, counters, distance, combined conditions; preload subweekly occurrences with dates/slots.
- Q5: equipment not in planned state recorded as unexecuted exception, actual state/reason required; default missed occurrence reschedule at frequency >= 2 weekly cycles; original due and history immutable.
- Q6: configurable package precedence and task deduplication, credit qualifying overlapping occurrences.
- Q7/Q8: configurable initial anchor; simulation; activation, deactivation, suspension, resumption and reset at all levels; preservation and recommissioning; no mutation of closed orders.
- Q9/Q10: existing normal maintenance readiness and planning, mandatory staffing; one automatic equipment-week parent window named WW_PM_EquipmentNumber, year in unique key, compatible slots; never assume permission to stop machine. Existing windows, bookings, and capacity are canonical.
- Q11: Work Group rota, HR leave, competencies, capacity, shift patterns, publishing and assignment; use existing workforce calendar and booking controls.
- Q12: finite capacity by default, criticality, statutory deadlines, overdue and workload prioritization; propose overtime, relief, alternate slot, escalation. No silent dropping.
- Mobile: assigned tasks, individual feedback, actual hours, exceptions, near miss, suborder, technical closure on device; print optional, offline sync subject to conflict checks. Temporarily disable only PM software-specific safety gate after implementation review; mandatory safe work, isolation and statutory rules remain.
## Incremental gates
1. Saved weekly setup and catalogue-derived equipment/assembly drafts; org super admin writes, scope-limited read. Drafts are not executable. First-day setting initially PM-specific; reconcile existing general cycle restriction before generation. Current scope org-wide, hierarchy overrides later.
2. Versioned hierarchy lifecycle and explicit activation, deterministic occurrence IDs, local calendar/DST, shifts, counter ingestion, all policy variants and preview. No early calls, no duplicate calls, no duplicate rollover.
3. Integrate existing work order creation and mandatory assessment/readiness, existing equipment window and booking model; transactional retry/reconciliation; approval and resource integrity. Scope-specific safety gate change only after safety review; keep general gates unchanged.
4. Work group rota integrated with workforce calendar and actual capacity; mobile, near misses, suborders, task outcome and closure; immutable history.
5. Test fixture covering multi-tenant isolation, year boundaries, maturity, retries, subweekly slots, unexecuted outcomes, suspension, capacity and procurement blockers; deploy develop only after checks.

Phase 1a adds persisted per-group, per-week draft rota entries for saved group members. A/B/C/D are placeholders only; no booking, shift-time calculation, publication, or approval is active. Org super admin required for initial rota setup.
