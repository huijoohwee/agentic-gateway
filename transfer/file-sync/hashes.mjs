const HASH_PRIORITY = new Map([
    ["sha512", 0],
    ["sha384", 1],
    ["sha256", 2],
    ["sha1", 3],
    ["git-blob", 3],
    ["quickxor", 4],
    ["md5", 5],
]);
export function normalizeFileSyncHashes(hashes) {
    const byAlgorithm = new Map();
    for (const hash of hashes) {
        const algorithm = hash.algorithm.normalize("NFC").toLowerCase();
        const value = hash.value.normalize("NFC");
        if (!/^[a-z][a-z0-9._-]{0,31}$/.test(algorithm) ||
            value.length === 0 ||
            value.length > 512 ||
            /\s/.test(value)) {
            throw new Error("Invalid tagged file-sync hash");
        }
        const existing = byAlgorithm.get(algorithm);
        if (existing && existing.value !== value) {
            throw new Error("Conflicting hashes for one algorithm");
        }
        byAlgorithm.set(algorithm, { algorithm, value });
    }
    return [...byAlgorithm.values()].sort(compareHashStrength);
}
export function compareFileSyncHashes(left, right) {
    const leftByAlgorithm = new Map(normalizeFileSyncHashes(left).map((hash) => [hash.algorithm, hash]));
    const rightByAlgorithm = new Map(normalizeFileSyncHashes(right).map((hash) => [hash.algorithm, hash]));
    const commonAlgorithms = [...leftByAlgorithm.keys()]
        .filter((algorithm) => rightByAlgorithm.has(algorithm))
        .sort((leftAlgorithm, rightAlgorithm) => compareHashStrength(leftByAlgorithm.get(leftAlgorithm), leftByAlgorithm.get(rightAlgorithm)));
    const algorithm = commonAlgorithms[0];
    if (!algorithm) {
        return { status: "unknown" };
    }
    const leftHash = leftByAlgorithm.get(algorithm);
    const rightHash = rightByAlgorithm.get(algorithm);
    if (leftHash.value === rightHash.value) {
        return { status: "equal", hash: leftHash };
    }
    return { status: "different", algorithm };
}
export function compareFileSyncContent(left, right) {
    if (!left || !right) {
        return left === right
            ? { status: "unknown" }
            : { status: "different", algorithm: "presence" };
    }
    if (left.kind !== right.kind || left.sizeBytes !== right.sizeBytes) {
        return { status: "different", algorithm: "metadata" };
    }
    if (left.kind === "directory") {
        return {
            status: "equal",
            hash: { algorithm: "directory", value: "directory" },
        };
    }
    return compareFileSyncHashes(left.hashes, right.hashes);
}
export function hasFileSyncSideChanged(current, baseline) {
    if (!baseline) {
        return false;
    }
    if (!current) {
        return true;
    }
    const comparison = compareFileSyncContent(current, baseline);
    if (comparison.status === "equal") {
        return false;
    }
    if (comparison.status === "different") {
        return true;
    }
    return current.revision !== baseline.revision;
}
function compareHashStrength(left, right) {
    const leftPriority = HASH_PRIORITY.get(left.algorithm) ?? 100;
    const rightPriority = HASH_PRIORITY.get(right.algorithm) ?? 100;
    return (leftPriority - rightPriority ||
        left.algorithm.localeCompare(right.algorithm));
}
const encodeBase64 = (bytes) => {
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
};
/** OneDrive's content hash, so a local file can be compared without downloading. */
export const computeQuickXor = (bytes) => {
    const hashBytes = new Uint8Array(20);
    for (let byteIndex = 0; byteIndex < bytes.byteLength; byteIndex += 1) {
        const shift = (byteIndex * 11) % 160;
        const value = bytes[byteIndex];
        for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
            if ((value & (1 << bitIndex)) === 0)
                continue;
            const outputBit = (shift + bitIndex) % 160;
            hashBytes[Math.floor(outputBit / 8)] ^= 1 << (outputBit % 8);
        }
    }
    let remainingLength = BigInt(bytes.byteLength);
    for (let index = 0; index < 8; index += 1) {
        hashBytes[12 + index] ^= Number(remainingLength & 0xffn);
        remainingLength >>= 8n;
    }
    return { algorithm: 'quickxor', value: encodeBase64(hashBytes) };
};
const digestHex = async (algorithm, bytes) => Array.from(new Uint8Array(await crypto.subtle.digest(algorithm, bytes)), (value) => value.toString(16).padStart(2, "0")).join("");
/** Git's own file ID, so a local file can be compared with a repository listing. */
export async function computeGitBlobHash(bytes) {
    const header = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
    const body = new Uint8Array(header.byteLength + bytes.byteLength);
    body.set(header);
    body.set(bytes, header.byteLength);
    return { algorithm: "git-blob", value: await digestHex("SHA-1", body) };
}
/** Every hash a supported remote can report. A local provider gives all of them. */
export async function computeFileSyncHashes(bytes) {
    return [
        { algorithm: "sha256", value: await digestHex("SHA-256", bytes) },
        await computeGitBlobHash(bytes),
        computeQuickXor(bytes),
    ];
}
