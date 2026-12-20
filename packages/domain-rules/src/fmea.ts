/**
 * Deterministic FMEA Risk Priority Number (RPN) scoring and
 * nonconformance recurrence cluster detection.
 */

import type { NonconformanceEvent, RecurrenceCluster, RiskBand } from './contracts.js';
import { FMEA_RECURRENCE_THRESHOLDS, type RecurrenceEscalationThresholds } from './rulesets.js';

const MS_PER_DAY = 86_400_000;

function assertFmeaScore(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1 || value > 10) {
    throw new RangeError(`${name} must be an integer between 1 and 10; received ${String(value)}.`);
  }
}

export function computeRpn(severity: number, occurrence: number, detectability: number): number {
  assertFmeaScore('severity', severity);
  assertFmeaScore('occurrence', occurrence);
  assertFmeaScore('detectability', detectability);
  return severity * occurrence * detectability;
}

export function classifyRiskBand(rpn: number): RiskBand {
  if (!Number.isInteger(rpn) || rpn < 1 || rpn > 1000) {
    throw new RangeError(`rpn must be an integer between 1 and 1000; received ${String(rpn)}.`);
  }

  const { riskBands } = FMEA_RECURRENCE_THRESHOLDS;
  if (rpn <= riskBands.LOW.max) return 'LOW';
  if (rpn <= riskBands.MEDIUM.max) return 'MEDIUM';
  if (rpn <= riskBands.HIGH.max) return 'HIGH';
  return 'CRITICAL';
}

export function detectRecurrenceClusters(
  events: NonconformanceEvent[],
  nowIsoUtc: string,
  thresholds: RecurrenceEscalationThresholds = FMEA_RECURRENCE_THRESHOLDS.recurrenceEscalation,
): RecurrenceCluster[] {
  const nowMs = Date.parse(nowIsoUtc);
  if (Number.isNaN(nowMs)) {
    throw new Error(`Invalid nowIsoUtc timestamp: ${nowIsoUtc}`);
  }

  const cutoff30dMs = nowMs - 30 * MS_PER_DAY;
  const cutoff90dMs = nowMs - 90 * MS_PER_DAY;

  const grouped = new Map<
    string,
    {
      componentKey: string;
      failureModeCode: string;
      events: NonconformanceEvent[];
    }
  >();

  for (const event of events) {
    const clusterKey = `${event.componentKey}::${event.failureModeCode}`;
    const existing = grouped.get(clusterKey);
    if (existing) {
      existing.events.push(event);
    } else {
      grouped.set(clusterKey, {
        componentKey: event.componentKey,
        failureModeCode: event.failureModeCode,
        events: [event],
      });
    }
  }

  const clusters: RecurrenceCluster[] = [];

  for (const [clusterKey, group] of grouped.entries()) {
    const orderedEvents = [...group.events].sort((a, b) => {
      const timeDiff = Date.parse(a.occurredAtUtc) - Date.parse(b.occurredAtUtc);
      if (timeDiff !== 0 && !Number.isNaN(timeDiff)) {
        return timeDiff;
      }
      return a.eventKey.localeCompare(b.eventKey);
    });

    let count30d = 0;
    let count90d = 0;
    let maxSeverity = 0;

    for (const event of orderedEvents) {
      if (event.severity > maxSeverity) {
        maxSeverity = event.severity;
      }
      const occurredMs = Date.parse(event.occurredAtUtc);
      if (Number.isNaN(occurredMs) || occurredMs > nowMs) {
        continue;
      }
      if (occurredMs >= cutoff90dMs) {
        count90d += 1;
      }
      if (occurredMs >= cutoff30dMs) {
        count30d += 1;
      }
    }

    const reasons: string[] = [];
    if (count30d >= thresholds.window30dMinCount) {
      reasons.push(`${count30d} events in 30d (threshold >= ${thresholds.window30dMinCount})`);
    }
    if (count90d >= thresholds.window90dMinCount) {
      reasons.push(`${count90d} events in 90d (threshold >= ${thresholds.window90dMinCount})`);
    }
    if (maxSeverity >= thresholds.singleEventCriticalSeverityThreshold) {
      reasons.push(
        `max severity ${maxSeverity} (threshold >= ${thresholds.singleEventCriticalSeverityThreshold})`,
      );
    }

    const escalationRequired = reasons.length > 0;

    clusters.push({
      clusterKey,
      componentKey: group.componentKey,
      failureModeCode: group.failureModeCode,
      count30d,
      count90d,
      maxSeverity,
      escalationRequired,
      escalationReason: escalationRequired ? reasons.join('; ') : 'Below escalation thresholds',
      eventKeys: orderedEvents.map((event) => event.eventKey),
    });
  }

  clusters.sort((a, b) => {
    if (a.escalationRequired !== b.escalationRequired) {
      return a.escalationRequired ? -1 : 1;
    }
    if (b.count30d !== a.count30d) {
      return b.count30d - a.count30d;
    }
    if (b.maxSeverity !== a.maxSeverity) {
      return b.maxSeverity - a.maxSeverity;
    }
    return a.clusterKey.localeCompare(b.clusterKey);
  });

  return clusters;
}
