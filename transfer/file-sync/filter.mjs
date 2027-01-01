import { normalizeFileSyncKey } from "./contract.mjs";
const MAX_PATTERNS = 64;
const MAX_PATTERN_LENGTH = 256;
/**
 * `*` and `?` stay inside one path segment, `**` crosses segments. Exclusions
 * win. An empty include list means everything.
 */
export function createFileSyncFilter(options) {
    const include = compile(options.include ?? []);
    const exclude = compile(options.exclude ?? []);
    return (key) => {
        const segments = normalizeFileSyncKey(key).split("/");
        return ((include.length === 0 || include.some((rule) => matches(rule, segments))) &&
            !exclude.some((rule) => matches(rule, segments)));
    };
}
function compile(patterns) {
    if (patterns.length > MAX_PATTERNS) {
        throw new Error("Too many file-sync filter patterns");
    }
    return patterns.map((pattern) => {
        if (pattern.length > MAX_PATTERN_LENGTH) {
            throw new Error("Invalid file-sync filter pattern");
        }
        return normalizeFileSyncKey(pattern).split("/");
    });
}
// Row-by-row matching keeps the cost at pattern × path, whatever the pattern.
function matches(rule, segments) {
    return matchSequence(rule, segments, (part) => part === "**", (part, segment) => matchSequence(Array.from(part), Array.from(segment), (character) => character === "*", (character, value) => character === "?" || character === value));
}
function matchSequence(pattern, values, isWildcard, matchesOne) {
    let reachable = Array.from({ length: values.length + 1 }, (_, index) => index === 0);
    for (const part of pattern) {
        const next = reachable.map(() => false);
        if (isWildcard(part)) {
            let open = false;
            for (let index = 0; index <= values.length; index += 1) {
                open ||= reachable[index];
                next[index] = open;
            }
        }
        else {
            for (let index = 0; index < values.length; index += 1) {
                next[index + 1] = reachable[index] && matchesOne(part, values[index]);
            }
        }
        reachable = next;
    }
    return reachable[values.length];
}
