/**
 * Splits a suggestion into plain and matching runs, so the search list can bold what was typed.
 * Pure: the server's Google reply carries no match offsets, so the typed words are matched here.
 */
export interface Run {
    text: string;
    match: boolean;
}

/** "sector 4" in "Sector 46, Gurugram" → [{ "Sector 4", match }, { "6, Gurugram" }]. */
export function highlight(text: string, query: string): Run[] {
    if (!text) return [];
    const words = query
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);
    const lower = text.toLowerCase();
    const hit = new Array<boolean>(text.length).fill(false);
    // The whole query first (so "sector 4" bolds across the space), then each word on its own.
    const needles = [query.trim().toLowerCase(), ...words].filter(Boolean);
    for (const needle of needles) {
        let from = 0;
        while (from <= lower.length - needle.length) {
            const at = lower.indexOf(needle, from);
            if (at < 0) break;
            hit.fill(true, at, at + needle.length);
            from = at + needle.length;
        }
    }
    const runs: Run[] = [];
    for (let i = 0; i < text.length; i++) {
        const last = runs[runs.length - 1];
        if (last && last.match === hit[i]) last.text += text[i];
        else runs.push({ text: text[i], match: hit[i] });
    }
    return runs;
}
