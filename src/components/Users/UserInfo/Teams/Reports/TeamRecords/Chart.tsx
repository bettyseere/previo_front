import { useMemo, useState } from "react";
import moment from "moment";
import Chart from "../../../../../Commons/Chart";
import { impulse } from "./helpers";

interface TeamDataChartProps {
    data: any[];
    action_btn?: React.ReactNode;
}

const MEASUREMENT_IDS = {
    contactTime: "f5daa493-5054-4ad2-97b0-d9db95e7cdd6",
    flightTime: "d4ebb79e-a0a8-4550-8bc4-e4336b8490a3",
    flightDistance: "73e0ac8f-b5e8-44f3-9557-2db5bb98c8ce"
};

// Impulse is not shown for this activity (same rule as the table).
const NO_IMPULSE_ACTIVITY_ID = "39ba0d2d-4a04-46e2-9a60-e208b682601c";

type MetricKey =
    | "rsi"
    | "ct"
    | "ft"
    | "jh"
    | "fd"
    | "power"
    | "pat"
    | "impulse";

const METRICS: {
    key: MetricKey;
    label: string;
    unit: string;
}[] = [
    { key: "rsi", label: "RSI", unit: "" },
    { key: "ct", label: "Contact Time", unit: "s" },
    { key: "ft", label: "Flight Time", unit: "s" },
    { key: "jh", label: "Jump Height", unit: "m" },
    { key: "fd", label: "Flight Distance", unit: "m" },
    { key: "power", label: "Peak Power", unit: "W/kg" },
    { key: "pat", label: "Peak PaT", unit: "/kg" },
    { key: "impulse", label: "Impulse", unit: "N·s/kg" }
];

function getNumber(value: any): number | undefined {
    if (value === null || value === undefined || value === "") {
        return undefined;
    }

    const number = Number(value);

    return Number.isFinite(number) ? number : undefined;
}

/** Flight time in ms: the paired value, or the row's own value if it IS a flight time. */
function getFlightTimeMs(row: any): number | undefined {
    return (
        getNumber(row.ft) ??
        (row.measurement_id === MEASUREMENT_IDS.flightTime
            ? getNumber(row.results)
            : undefined)
    );
}

function getMetricValue(row: any, metric: MetricKey): number | undefined {
    const result = getNumber(row.results);

    switch (metric) {
        case "rsi":
            return getNumber(row.rsi);

        case "ct": {
            const value =
                getNumber(row.ct) ??
                (row.measurement_id === MEASUREMENT_IDS.contactTime
                    ? result
                    : undefined);

            return value !== undefined ? value / 1000 : undefined;
        }

        case "ft": {
            const value = getFlightTimeMs(row);

            return value !== undefined ? value / 1000 : undefined;
        }

        case "jh": {
            const flightTime = getFlightTimeMs(row);

            if (flightTime === undefined) return undefined;

            return 4.903 * Math.pow(flightTime / 1000 / 2, 2);
        }

        case "fd": {
            const value =
                getNumber(row.fd) ??
                (row.measurement_id === MEASUREMENT_IDS.flightDistance
                    ? result
                    : undefined);

            return value !== undefined ? value / 1000 : undefined;
        }

        case "power":
            return getNumber(row.power);

        case "pat":
            return getNumber(row.pat);

        case "impulse": {
            if (row.parent_activity_id === NO_IMPULSE_ACTIVITY_ID) {
                return undefined;
            }

            const storedValue = getNumber(row.impulse);

            if (storedValue !== undefined) return storedValue;

            const flightTime = getFlightTimeMs(row);

            if (flightTime === undefined) return undefined;

            return impulse(1, flightTime / 1000);
        }

        default:
            return undefined;
    }
}

export default function TeamDataChart({
    data,
    action_btn
}: TeamDataChartProps) {
    const [selectedMetric, setSelectedMetric] = useState<MetricKey>("rsi");

    const metric = METRICS.find(item => item.key === selectedMetric)!;

    const chartData = useMemo(() => {
        if (!data?.length) return [];

        return data
            .map(row => {
                const value = getMetricValue(row, selectedMetric);

                if (value === undefined || !row.athlete || !row.created_at) {
                    return null;
                }

                return {
                    id: row.id,
                    athlete: row.athlete,
                    athlete_id: row.athlete_id,
                    activity: row.activity || "Unknown",
                    // The table reads created_at as UTC; do the same here so
                    // chart dates and buckets match the table's times.
                    created_at: moment.utc(row.created_at).toISOString(),
                    results: value
                };
            })
            .filter((row): row is NonNullable<typeof row> => row !== null)
            .sort(
                (a, b) =>
                    new Date(a.created_at).getTime() -
                    new Date(b.created_at).getTime()
            );
    }, [data, selectedMetric]);

    return (
        <div className="w-full space-y-3">
            {/* Metric selector */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3">
                <div>
                    <h3 className="text-sm font-semibold text-gray-800">
                        Team Performance
                    </h3>

                    <p className="text-xs text-gray-500">
                        Compare athlete performance over time
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <label
                        htmlFor="team-performance-metric"
                        className="text-xs text-gray-600"
                    >
                        Metric
                    </label>

                    <select
                        id="team-performance-metric"
                        value={selectedMetric}
                        onChange={e =>
                            setSelectedMetric(e.target.value as MetricKey)
                        }
                        className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
                    >
                        {METRICS.map(item => (
                            <option key={item.key} value={item.key}>
                                {item.label}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            {/* Chart */}
            <Chart
                data={chartData}
                valueKey="results"
                xKey="created_at"
                seriesKey="athlete"
                filterableAttributes={["activity"]}
                defaultSelection={{
                    // Averaging across different tests mixes unlike jumps,
                    // so start on one activity.
                    activity: "first"
                }}
                hasDates={true}
                defaultChartType="line"
                aggregation="average"
                displayName={metric.label}
                yAxisLabel={
                    metric.unit
                        ? `${metric.label} (${metric.unit})`
                        : metric.label
                }
                action_btn={action_btn}
                // Space taken by the page nav, metric selector, toolbar and footer.
                // Raise it if the page still scrolls, lower it if there's spare room.
                heightOffset={400}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-gray-500">
                <span>Showing {chartData.length} performance records</span>

                <span>
                    Multiple records in the same time interval are averaged
                    per athlete
                </span>
            </div>
        </div>
    );
}
