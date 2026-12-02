
const normalize = (str: string) => str.trim().toLowerCase();

const CONTACT_TIME_ID = "f5daa493-5054-4ad2-97b0-d9db95e7cdd6";
const FLIGHT_TIME_ID = "d4ebb79e-a0a8-4550-8bc4-e4336b8490a3";
const FLIGHT_DISTANCE_ID = "73e0ac8f-b5e8-44f3-9557-2db5bb98c8ce";

export const computeRSI = (group: any[]) => {
    if (group.length < 2) return;

    const sliced = group;

    for (let i = 0; i < sliced.length - 1; i++) {
        const a = sliced[i];
        const b = sliced[i + 1];

        const measA = normalize(a.measurement_id);
        const measB = normalize(b.measurement_id);

        // Flight Time + Contact Time
        if (measA === FLIGHT_TIME_ID && measB === CONTACT_TIME_ID) {
            b.rsi = a.results / b.results;
            b.ft = a.results;
            b.start = a.start || b.start;

            // Both records belong to the surviving row
            b._paired_ids = [a.id, b.id];

            a._shouldRemove = true;
        }

        // Contact Time + Flight Time
        if (measA === CONTACT_TIME_ID && measB === FLIGHT_TIME_ID) {
            a.rsi = b.results / a.results;
            a.ft = b.results;
            a.start = a.start || b.start;

            a._paired_ids = [a.id, b.id];

            b._shouldRemove = true;
        }

        // Contact Time + Flight Distance
        if (measA === CONTACT_TIME_ID && measB === FLIGHT_DISTANCE_ID) {
            a.fd = b.results;
            a.fd_units = b.units;
            a.start = a.start || b.start;

            a._paired_ids = [a.id, b.id];

            b._shouldRemove = true;
        }

        // Flight Distance + Contact Time
        if (measB === CONTACT_TIME_ID && measA === FLIGHT_DISTANCE_ID) {
            b.fd = a.results;
            b.fd_units = a.units;
            b.start = a.start || b.start;

            b._paired_ids = [a.id, b.id];

            a._shouldRemove = true;
        }
    }
};


export const computePower = (group: any[]) => {
    if (group.length < 2) return;

    const sliced = group;

    for (let i = 0; i < sliced.length - 1; i++) {
        const a = sliced[i];
        const b = sliced[i + 1];

        const measA = normalize(a.measurement_id);
        const measB = normalize(b.measurement_id);

        if (
            (measA === CONTACT_TIME_ID && measB === FLIGHT_TIME_ID) ||
            (measA === FLIGHT_TIME_ID && measB === CONTACT_TIME_ID)
        ) {
            const contactTime =
                measA === CONTACT_TIME_ID ? a.results : b.results;

            const flightTime =
                measA === FLIGHT_TIME_ID ? a.results : b.results;

            const g = 9.806;
            const pc = 1;

            const vfin_val = vfin(flightTime / 1000, g);
            const a_val = a_const(
                a.parent_activity_id,
                contactTime / 1000,
                vfin_val
            );

            const power = (pc * ((a_val + g) * 1.6) * vfin_val) / 2;

            if (measA === CONTACT_TIME_ID) {
                a.power = power;
            } else {
                b.power = power;
            }
        }
    }
};


export const computePat = (group: any[]) => {
    if (group.length < 2) return;

    const sliced = group;

    for (let i = 0; i < sliced.length - 1; i++) {
        const a = sliced[i];
        const b = sliced[i + 1];

        const measA = normalize(a.measurement_id);
        const measB = normalize(b.measurement_id);

        if (
            (measA === CONTACT_TIME_ID && measB === FLIGHT_TIME_ID) ||
            (measA === FLIGHT_TIME_ID && measB === CONTACT_TIME_ID)
        ) {
            const contactTime =
                (measA === CONTACT_TIME_ID ? a.results : b.results) / 1000;

            const flightTime =
                (measA === FLIGHT_TIME_ID ? a.results : b.results) / 1000;

            const pc = 1;
            const g = 9.806;

            const vfin_val = vfin(flightTime, g);

            const a_val = a_const(
                a.parent_activity_id,
                contactTime,
                vfin_val
            );

            const pat = ((pc * (a_val + g)) * 1.6) / g;

            if (measA === CONTACT_TIME_ID) {
                a.pat = pat;
            } else {
                b.pat = pat;
            }
        }
    }
};


const activity_percentage_mapping: Record<string, number> = {
    "8ee36943-154d-4a39-a81a-be8fb9fe4fc0": 0.58,
    "af550580-8db6-49b5-b855-3da4a8f334e9": 0.77,
    "335df26d-6968-45f5-a7f9-19ac37ff0609": 0.58
};


const vfin = (ft: number, g: number) => g * (ft / 2);


// A = Vfin / (x%tc)
const a_const = (
    activity_id: string,
    ct: number,
    vfin: number
) => {
    const percentage = activity_percentage_mapping[activity_id];

    return vfin / (percentage * ct);
};


export const impulse = (pc: number, ft: number) => {
    const g = 9.806;

    return pc * vfin(ft, g);
};
