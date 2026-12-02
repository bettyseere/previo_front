const normalize = (str: string) => str.trim().toLowerCase();

const CONTACT_TIME_ID = "f5daa493-5054-4ad2-97b0-d9db95e7cdd6";
const FLIGHT_TIME_ID = "d4ebb79e-a0a8-4550-8bc4-e4336b8490a3";
const FLIGHT_DISTANCE_ID = "73e0ac8f-b5e8-44f3-9557-2db5bb98c8ce";

const G = 9.806;

type PairKind = "flight" | "distance";

interface Pair {
    ct: any; // the surviving contact time row
    other: any; // the flight time / flight distance row merged into it
    kind: PairKind;
}

/**
 * Finds contact time + flight time / flight distance pairs among neighbouring
 * rows of one exercise group.
 *
 * Rules that prevent the old "FT1, CT1, FT2, CT2" overwrite problem:
 *  - a row can be merged into a contact row only once
 *  - a contact row takes at most one flight time and one flight distance
 *
 * Pairing is stateless, so every compute* function can call it and get the
 * same result regardless of call order.
 */
const findPairs = (group: any[]): Pair[] => {
    const pairs: Pair[] = [];
    const consumed = new Set<any>();
    const kindsByContact = new Map<any, Set<PairKind>>();

    for (let i = 0; i < group.length - 1; i++) {
        const a = group[i];
        const b = group[i + 1];

        const measA = normalize(a.measurement_id);
        const measB = normalize(b.measurement_id);

        let ct: any;
        let other: any;
        let kind: PairKind;

        if (measA === CONTACT_TIME_ID && measB === FLIGHT_TIME_ID) {
            ct = a;
            other = b;
            kind = "flight";
        } else if (measA === FLIGHT_TIME_ID && measB === CONTACT_TIME_ID) {
            ct = b;
            other = a;
            kind = "flight";
        } else if (measA === CONTACT_TIME_ID && measB === FLIGHT_DISTANCE_ID) {
            ct = a;
            other = b;
            kind = "distance";
        } else if (measA === FLIGHT_DISTANCE_ID && measB === CONTACT_TIME_ID) {
            ct = b;
            other = a;
            kind = "distance";
        } else {
            continue;
        }

        if (consumed.has(other)) continue;

        const kinds = kindsByContact.get(ct) ?? new Set<PairKind>();
        if (kinds.has(kind)) continue;

        kinds.add(kind);
        kindsByContact.set(ct, kinds);
        consumed.add(other);

        pairs.push({ ct, other, kind });
    }

    return pairs;
};

/** Merges `other` into `ct`: both ids are kept so deleting removes both records. */
const markMerged = ({ ct, other }: Pair) => {
    ct.start = ct.start || other.start;
    ct._paired_ids = Array.from(
        new Set([...(ct._paired_ids ?? [ct.id]), ct.id, other.id])
    );
    other._shouldRemove = true;
};

export const computeRSI = (group: any[]) => {
    if (group.length < 2) return;

    findPairs(group).forEach(pair => {
        const { ct, other, kind } = pair;

        if (kind === "flight") {
            ct.rsi = other.results / ct.results;
            ct.ft = other.results;
        } else {
            ct.fd = other.results;
            ct.fd_units = other.units;
        }

        markMerged(pair);
    });
};

export const computePower = (group: any[]) => {
    if (group.length < 2) return;

    findPairs(group)
        .filter(pair => pair.kind === "flight")
        .forEach(({ ct, other }) => {
            const contactTime = ct.results / 1000;
            const flightTime = other.results / 1000;

            const vfin_val = vfin(flightTime, G);
            const a_val = a_const(ct.parent_activity_id, contactTime, vfin_val);

            ct.power = (1 * ((a_val + G) * 1.6) * vfin_val) / 2;
        });
};

export const computePat = (group: any[]) => {
    if (group.length < 2) return;

    findPairs(group)
        .filter(pair => pair.kind === "flight")
        .forEach(({ ct, other }) => {
            const contactTime = ct.results / 1000;
            const flightTime = other.results / 1000;

            const vfin_val = vfin(flightTime, G);
            const a_val = a_const(ct.parent_activity_id, contactTime, vfin_val);

            ct.pat = (1 * (a_val + G) * 1.6) / G;
        });
};

const activity_percentage_mapping: Record<string, number> = {
    "8ee36943-154d-4a39-a81a-be8fb9fe4fc0": 0.58,
    "af550580-8db6-49b5-b855-3da4a8f334e9": 0.77,
    "335df26d-6968-45f5-a7f9-19ac37ff0609": 0.58
};

const vfin = (ft: number, g: number) => g * (ft / 2);

// A = Vfin / (x% * tc). Activities without a percentage give NaN,
// which the table and chart treat as "no value".
const a_const = (activity_id: string, ct: number, vfin: number) => {
    const percentage = activity_percentage_mapping[activity_id];

    return vfin / (percentage * ct);
};

export const impulse = (pc: number, ft: number) => {
    return pc * vfin(ft, G);
};
