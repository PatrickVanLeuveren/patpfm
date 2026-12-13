/**
 * Free to spend, opened up: every line of the build-up with the data it was calculated from.
 * The totals come from the stored result; the details are read with the same queries the
 * calculation blocks use, so they add up to those totals.
 */

export const SERIES = `CASE WHEN s.type = 'transfer' THEN 'Transfer to own account' WHEN s.manual THEN s.label ELSE coalesce(nullif(m.display_name, 'Unknown'), initcap(s.label), 'Unknown') END`;

