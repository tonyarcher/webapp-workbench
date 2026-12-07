import type { EditionSection } from '../../packages/core/types';

/** Split edition sections (payload order) into a lead story and grid cards. */
export interface LeadPartition {
    lead: EditionSection | null;
    rest: EditionSection[];
}

function hasLeadBody(section: EditionSection): boolean {
    return (section.summary?.length ?? 0) > 0 || (section.excerpts?.length ?? 0) > 0;
}

/**
 * The lead is the first section with a summary or excerpts, else the first
 * section. Everything else keeps payload order in `rest`.
 */
export function partitionLead(sections: EditionSection[]): LeadPartition {
    if (sections.length === 0) return { lead: null, rest: [] };
    const lead = sections.find(hasLeadBody) ?? sections[0];
    if (lead === undefined) return { lead: null, rest: [] };
    const rest = sections.filter((section) => section !== lead);
    const partition: LeadPartition = { lead, rest };
    return partition;
}
