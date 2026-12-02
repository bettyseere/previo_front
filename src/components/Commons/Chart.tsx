import React, {
    ReactNode,
    useEffect,
    useMemo,
    useRef,
    useState
} from "react";
import {
    LineChart,
    Line,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    CartesianGrid,
    ReferenceLine,
    Brush,
    ResponsiveContainer
} from "recharts";

type Granularity =
    | "auto"
    | "hourly"
    | "2hourly"
    | "daily"
    | "weekly"
    | "monthly"
    | "annual";

type Aggregation = "sum" | "average" | "latest";

interface ChartProps<T> {
    data: T[];
    filterableAttributes: (keyof T)[];
    yAxisLabel?: string;
    valueKey: keyof T;
    displayName?: string;
    action_btn?: ReactNode;
    xKey?: keyof T;
    defaultFilter?: Record<string, string>;
    hasDates?: boolean;
    defaultChartType?: "bar" | "line";
    defaultSelection?: Record<string, "first" | "all">;
    seriesKey?: keyof T;
    seriesNameKey?: keyof T;
    aggregation?: Aggregation;
    /** Pixels of other UI on the page (nav, headers, footers) so the chart fits in 100vh. */
    heightOffset?: number;
}

const SERIES_COLORS = [
    "#3A8DC7",
    "#16A085",
    "#E67E22",
    "#8E44AD",
    "#D35400",
    "#2C3E50",
    "#C0392B",
    "#7F8C8D",
    "#27AE60",
    "#2980B9"
];

/** Minimum horizontal space (px) given to each x-axis label. */
const TICK_SLOT_PX = 80;
/** Above this many points: hide dots and show the zoom brush. */
const DENSE_THRESHOLD = 40;

/* ------------------------------------------------------------------ */
/* Date helpers                                                        */
/* ------------------------------------------------------------------ */

function pad(n: number) {
    return String(n).padStart(2, "0");
}

function startOfDay(d: Date) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
}

function addDays(d: Date, n: number) {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
}

function startOfISOWeek(d: Date) {
    const x = startOfDay(d);
    const day = x.getDay() || 7;
    if (day !== 1) x.setDate(x.getDate() - (day - 1));
    return x;
}

function getISOWeekNumber(d: Date) {
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const week = Math.ceil(
        ((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7
    );
    return { year: date.getUTCFullYear(), week };
}

/** YYYY-MM-DD in LOCAL time (toISOString() would shift the day for UTC+3 etc.). */
function toLocalISODate(d: Date) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function bucketStart(date: Date, mode: Exclude<Granularity, "auto">): Date {
    const d = new Date(date);

    switch (mode) {
        case "hourly":
            d.setMinutes(0, 0, 0);
            return d;
        case "2hourly":
            d.setHours(Math.floor(d.getHours() / 2) * 2, 0, 0, 0);
            return d;
        case "daily":
            return startOfDay(d);
        case "weekly":
            return startOfISOWeek(d);
        case "monthly":
            return new Date(d.getFullYear(), d.getMonth(), 1);
        case "annual":
            return new Date(d.getFullYear(), 0, 1);
    }
}

function formatLabel(date: Date, mode: Exclude<Granularity, "auto">) {
    const y = String(date.getFullYear()).slice(-2);
    const m = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());

    switch (mode) {
        case "hourly":
        case "2hourly":
            return `${dd}-${m} ${hh}:00`;
        case "daily":
            return `${dd}-${m}-${y}`;
        case "weekly": {
            const { year, week } = getISOWeekNumber(date);
            return `W${week}/${year}`;
        }
        case "monthly":
            return `${m}-${y}`;
        case "annual":
            return `${date.getFullYear()}`;
    }
}

function getDateValue(value: any): Date | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function getNumericValue(value: any): number | null {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function aggregateValues(
    values: number[],
    aggregation: Aggregation
): number | null {
    if (!values.length) return null;

    switch (aggregation) {
        case "average":
            return values.reduce((s, v) => s + v, 0) / values.length;
        case "latest":
            return values[values.length - 1];
        case "sum":
        default:
            return values.reduce((s, v) => s + v, 0);
    }
}

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

function useElementWidth<E extends HTMLElement>() {
    const ref = useRef<E>(null);
    const [width, setWidth] = useState(0);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        setWidth(el.clientWidth);

        const observer = new ResizeObserver(entries => {
            setWidth(entries[0].contentRect.width);
        });

        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    return [ref, width] as const;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const selectCls =
    "min-w-0 rounded border border-gray-300 bg-white px-2 py-1 text-sm";
const labelCls = "text-xs text-gray-600";

export default function Chart<T extends Record<string, any>>({
    data,
    filterableAttributes,
    valueKey,
    yAxisLabel,
    displayName = "Value",
    xKey = "date",
    action_btn,
    defaultFilter = {},
    hasDates = false,
    defaultChartType = "bar",
    defaultSelection = {},
    seriesKey,
    seriesNameKey,
    aggregation = "sum",
    heightOffset = 300
}: ChartProps<T>) {
    const [chartType, setChartType] = useState<"bar" | "line">(defaultChartType);
    const [filters, setFilters] = useState<Record<string, string>>(defaultFilter);
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [granularity, setGranularity] = useState<Granularity>("auto");

    // Readout state: hovering previews a bucket, clicking pins it.
    const [hoverLabel, setHoverLabel] = useState<string | null>(null);
    const [pinnedLabel, setPinnedLabel] = useState<string | null>(null);
    const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(new Set());
    const [hoverSeries, setHoverSeries] = useState<string | null>(null);

    const rangeTouched = useRef(false);
    const userUnpinned = useRef(false);
    const [chartBoxRef, chartWidth] = useElementWidth<HTMLDivElement>();

    const attributeKeys = useMemo(
        () => filterableAttributes.map(String),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [filterableAttributes.join("|")]
    );

    const defaultSelectionKey = JSON.stringify(defaultSelection);

    /* ----------------------------- date range ----------------------------- */

    const dateBounds = useMemo(() => {
        if (!hasDates) return { from: "", to: "" };

        const times = data
            .map(row => getDateValue(row[xKey])?.getTime())
            .filter((t): t is number => t !== undefined);

        if (!times.length) return { from: "", to: "" };

        return {
            from: toLocalISODate(new Date(Math.min(...times))),
            to: toLocalISODate(new Date(Math.max(...times)))
        };
    }, [data, xKey, hasDates]);

    // Follow the data's range until the user picks their own.
    useEffect(() => {
        if (!rangeTouched.current) {
            setFrom(dateBounds.from);
            setTo(dateBounds.to);
        }
    }, [dateBounds.from, dateBounds.to]);

    /* ------------------------------- filters ------------------------------ */

    const optionsByAttr = useMemo(() => {
        const options: Record<string, string[]> = {};

        attributeKeys.forEach(key => {
            const values = new Set<string>();
            data.forEach(row => {
                if (row[key] !== null && row[key] !== undefined) {
                    values.add(String(row[key]));
                }
            });
            options[key] = Array.from(values).sort((a, b) => a.localeCompare(b));
        });

        return options;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data, attributeKeys.join("|")]);

    // Apply "first" defaults only when there is no valid selection yet,
    // so a refetch doesn't overwrite what the user picked.
    useEffect(() => {
        const selection = JSON.parse(defaultSelectionKey);

        setFilters(current => {
            const next = { ...current };
            let changed = false;

            attributeKeys.forEach(key => {
                const options = optionsByAttr[key] ?? [];

                if (selection[key] === "first" && options.length) {
                    if (!current[key] || !options.includes(current[key])) {
                        next[key] = options[0];
                        changed = true;
                    }
                }
            });

            return changed ? next : current;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [optionsByAttr, defaultSelectionKey]);

    /* ----------------------------- granularity ---------------------------- */

    const mode = useMemo<Exclude<Granularity, "auto">>(() => {
        if (!hasDates || !from || !to) return "daily";
        if (granularity !== "auto") return granularity;

        const start = new Date(`${from}T00:00:00`);
        const end = new Date(`${to}T00:00:00`);

        const diffDays =
            (startOfDay(addDays(end, 1)).getTime() -
                startOfDay(start).getTime()) /
            86400000;

        if (diffDays <= 1) return "hourly";
        if (diffDays <= 2) return "2hourly";
        if (diffDays <= 7) return "daily";
        if (diffDays <= 60) return "weekly";
        if (diffDays <= 365) return "monthly";
        return "annual";
    }, [granularity, hasDates, from, to]);

    /* ------------------------------ filtering ----------------------------- */

    const filtered = useMemo(() => {
        let rows = [...data];

        Object.entries(filters).forEach(([key, value]) => {
            if (value) rows = rows.filter(row => String(row[key]) === value);
        });

        if (hasDates && from && to) {
            const start = new Date(`${from}T00:00:00`);
            const end = addDays(new Date(`${to}T00:00:00`), 1);

            rows = rows.filter(row => {
                const date = getDateValue(row[xKey]);
                return date !== null && date >= start && date < end;
            });
        }

        return rows;
    }, [data, filters, hasDates, from, to, xKey]);

    /* ------------------------------- grouping ----------------------------- */

    const grouped = useMemo(() => {
        type Bucket = {
            key: string;
            ts: number;
            label: string;
            values: Record<string, number[]>;
        };

        const buckets = new Map<string, Bucket>();

        const sortedRows = [...filtered].sort((a, b) => {
            if (hasDates) {
                return (
                    (getDateValue(a[xKey])?.getTime() ?? 0) -
                    (getDateValue(b[xKey])?.getTime() ?? 0)
                );
            }
            return String(a[xKey]).localeCompare(String(b[xKey]));
        });

        sortedRows.forEach(row => {
            const value = getNumericValue(row[valueKey]);
            if (value === null) return; // missing is not zero

            let key: string;
            let label: string;
            let ts = buckets.size; // insertion order for non-date x axes

            if (hasDates) {
                const date = getDateValue(row[xKey]);
                if (!date) return;

                const start = bucketStart(date, mode);
                ts = start.getTime();
                key = String(ts);
                label = formatLabel(start, mode);
            } else {
                label = String(row[xKey] ?? "Unknown");
                key = label;
            }

            let bucket = buckets.get(key);
            if (!bucket) {
                bucket = { key, ts, label, values: {} };
                buckets.set(key, bucket);
            }

            const seriesName = seriesKey
                ? String(seriesNameKey ? row[seriesNameKey] : row[seriesKey])
                : "value";

            (bucket.values[seriesName] ??= []).push(value);
        });

        const list = Array.from(buckets.values());
        if (hasDates) list.sort((a, b) => a.ts - b.ts);

        return list.map(bucket => {
            const result: Record<string, any> = { label: bucket.label };

            Object.entries(bucket.values).forEach(([name, values]) => {
                result[name] = aggregateValues(values, aggregation);
            });

            return result;
        });
    }, [filtered, valueKey, xKey, hasDates, mode, seriesKey, seriesNameKey, aggregation]);

    const seriesNames = useMemo(() => {
        if (!seriesKey) return ["value"];

        const names = new Set<string>();

        filtered.forEach(row => {
            const value = seriesNameKey ? row[seriesNameKey] : row[seriesKey];
            if (value !== null && value !== undefined) names.add(String(value));
        });

        return Array.from(names).sort((a, b) => a.localeCompare(b));
    }, [filtered, seriesKey, seriesNameKey]);

    const colorOf = useMemo(() => {
        const map = new Map<string, string>();
        seriesNames.forEach((name, i) =>
            map.set(name, SERIES_COLORS[i % SERIES_COLORS.length])
        );
        return (name: string) => map.get(name) ?? SERIES_COLORS[0];
    }, [seriesNames]);

    const visibleSeries = useMemo(
        () => seriesNames.filter(name => !hiddenSeries.has(name)),
        [seriesNames, hiddenSeries]
    );

    const nameOf = (name: string) => (name === "value" ? displayName : name);

    /* ------------------------------ formatting ---------------------------- */

    const formatNumber = (value: any) =>
        typeof value === "number" ? value.toFixed(3) : value;

    const formatAxis = (value: any) =>
        typeof value === "number"
            ? new Intl.NumberFormat(undefined, {
                  notation: "compact",
                  maximumFractionDigits: 2
              }).format(value)
            : value;

    /* ------------------------------ readout ------------------------------- */

    const rowByLabel = useMemo(() => {
        const map = new Map<string, Record<string, any>>();
        grouped.forEach(row => map.set(row.label, row));
        return map;
    }, [grouped]);

    const activeLabel =
        hoverLabel && rowByLabel.has(hoverLabel)
            ? hoverLabel
            : pinnedLabel && rowByLabel.has(pinnedLabel)
              ? pinnedLabel
              : null;

    const activeRow = activeLabel ? rowByLabel.get(activeLabel)! : null;

    // Start pinned on the latest bucket (until the user unpins on purpose).
    useEffect(() => {
        if (userUnpinned.current || !grouped.length) return;

        if (!pinnedLabel || !rowByLabel.has(pinnedLabel)) {
            setPinnedLabel(grouped[grouped.length - 1].label);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [grouped]);

    const readout = useMemo(() => {
        if (!activeRow) return [];

        return visibleSeries
            .filter(name => typeof activeRow[name] === "number")
            .map(name => ({ name, value: activeRow[name] as number }))
            .sort(
                (a, b) =>
                    (b.name === hoverSeries ? 1 : 0) -
                        (a.name === hoverSeries ? 1 : 0) || b.value - a.value
            );
    }, [activeRow, visibleSeries, hoverSeries]);

    const handleMove = (state: any) => {
        const label = state?.activeLabel;
        if (label !== undefined && label !== null) setHoverLabel(String(label));
    };

    const handleClick = (state: any) => {
        const label = state?.activeLabel;
        if (label === undefined || label === null) return;

        const next = String(label);

        if (pinnedLabel === next) {
            userUnpinned.current = true;
            setPinnedLabel(null);
        } else {
            userUnpinned.current = false;
            setPinnedLabel(next);
        }
    };

    /* -------------------------------- reset ------------------------------- */

    const resetFilters = () => {
        const next: Record<string, string> = { ...defaultFilter };

        attributeKeys.forEach(key => {
            const options = optionsByAttr[key] ?? [];
            if (defaultSelection[key] === "first" && options.length && !next[key]) {
                next[key] = options[0];
            }
        });

        rangeTouched.current = false;
        setFilters(next);
        setFrom(dateBounds.from);
        setTo(dateBounds.to);
        setGranularity("auto");
        setChartType(defaultChartType);
        setHiddenSeries(new Set());
        userUnpinned.current = false;
        setPinnedLabel(grouped.length ? grouped[grouped.length - 1].label : null);
        setHoverLabel(null);
    };

    const toggleSeries = (name: string) =>
        setHiddenSeries(current => {
            const next = new Set(current);
            next.has(name) ? next.delete(name) : next.add(name);
            return next;
        });

    /* ------------------------------ chart parts --------------------------- */

    // Fade every series except the one under the cursor.
    const dim = (name: string) =>
        hoverSeries && hoverSeries !== name ? 0.2 : 1;

    const count = grouped.length;
    const dense = count > DENSE_THRESHOLD;

    // Show only as many x labels as physically fit.
    const maxTicks = Math.max(2, Math.floor(chartWidth / TICK_SLOT_PX));
    const tickInterval = count <= maxTicks ? 0 : Math.ceil(count / maxTicks) - 1;

    const sharedParts = [
        <CartesianGrid key="grid" strokeDasharray="3 3" vertical={false} />,
        <XAxis
            key="x"
            dataKey="label"
            interval={tickInterval}
            minTickGap={12}
            height={28}
            tick={{ fontSize: 10, fill: "#6b7280" }}
            tickMargin={6}
        />,
        <YAxis
            key="y"
            width={yAxisLabel ? 64 : 46}
            tick={{ fontSize: 10, fill: "#6b7280" }}
            tickFormatter={formatAxis}
            domain={["auto", "auto"]}
            label={
                yAxisLabel
                    ? {
                          value: yAxisLabel,
                          angle: -90,
                          position: "insideLeft",
                          style: { fontSize: 11, fill: "#6b7280" }
                      }
                    : undefined
            }
        />,
        // Renders only the hover cursor; values are shown in the fixed readout.
        <Tooltip
            key="tip"
            content={() => null}
            isAnimationActive={false}
            cursor={
                chartType === "bar"
                    ? { fill: "rgba(107,114,128,0.12)" }
                    : { stroke: "#9ca3af", strokeDasharray: "3 3" }
            }
        />,
        activeLabel ? (
            <ReferenceLine
                key="pin"
                x={activeLabel}
                stroke={pinnedLabel === activeLabel ? "#6b7280" : "#9ca3af"}
                strokeDasharray={pinnedLabel === activeLabel ? undefined : "3 3"}
            />
        ) : null,
        dense ? (
            <Brush
                key="brush"
                dataKey="label"
                height={22}
                travellerWidth={8}
                stroke="#9ca3af"
            />
        ) : null
    ];

    const chartProps = {
        accessibilityLayer: false,
        data: grouped,
        margin: { top: 8, right: 12, bottom: 0, left: 0 },
        onMouseMove: handleMove,
        onMouseLeave: () => {
            setHoverLabel(null);
            setHoverSeries(null);
        },
        onClick: handleClick
    };

    /* -------------------------------- render ------------------------------ */

    return (
        <div
            className="w-full rounded-lg border border-gray-200 bg-white p-3 shadow-sm"
            style={{
                ["--chart-h" as any]: `clamp(300px, calc(100vh - ${heightOffset}px), 720px)`
            }}
        >
            <style>{`.chart-no-focus *:focus, .chart-no-focus *:focus-visible { outline: none !important; } .chart-panel { max-height: 14rem; } @media (min-width: 1024px) { .chart-panel { height: var(--chart-h); max-height: none; } }`}</style>
            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex items-center gap-1">
                    <label className={labelCls}>Chart</label>
                    <select
                        className={selectCls}
                        value={chartType}
                        onChange={e => setChartType(e.target.value as "bar" | "line")}
                    >
                        <option value="line">Line</option>
                        <option value="bar">Bar</option>
                    </select>
                </div>

                {attributeKeys.map(key => (
                    <div key={key} className="flex min-w-0 items-center gap-1">
                        <label className={`${labelCls} capitalize`}>
                            {key.replace(/_/g, " ")}
                        </label>
                        <select
                            className={`${selectCls} max-w-[10rem]`}
                            value={filters[key] ?? ""}
                            onChange={e =>
                                setFilters(current => ({
                                    ...current,
                                    [key]: e.target.value
                                }))
                            }
                        >
                            {defaultSelection[key] !== "first" && (
                                <option value="">
                                    All {key.replace(/_/g, " ")}
                                </option>
                            )}
                            {(optionsByAttr[key] ?? []).map(value => (
                                <option key={value} value={value}>
                                    {value}
                                </option>
                            ))}
                        </select>
                    </div>
                ))}

                {hasDates && (
                    <>
                        <div className="flex items-center gap-1">
                            <label className={labelCls}>From</label>
                            <input
                                type="date"
                                className={selectCls}
                                value={from}
                                max={to || undefined}
                                onChange={e => {
                                    rangeTouched.current = true;
                                    setFrom(e.target.value);
                                }}
                            />
                        </div>

                        <div className="flex items-center gap-1">
                            <label className={labelCls}>To</label>
                            <input
                                type="date"
                                className={selectCls}
                                value={to}
                                min={from || undefined}
                                onChange={e => {
                                    rangeTouched.current = true;
                                    setTo(e.target.value);
                                }}
                            />
                        </div>

                        <select
                            className={selectCls}
                            value={granularity}
                            onChange={e => setGranularity(e.target.value as Granularity)}
                        >
                            <option value="auto">Auto interval</option>
                            <option value="hourly">Hourly</option>
                            <option value="2hourly">2-hourly</option>
                            <option value="daily">Daily</option>
                            <option value="weekly">Weekly</option>
                            <option value="monthly">Monthly</option>
                            <option value="annual">Annual</option>
                        </select>
                    </>
                )}

                <div className="ml-auto flex items-center gap-2">
                    <button
                        className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50"
                        onClick={resetFilters}
                    >
                        Reset
                    </button>
                    {action_btn}
                </div>
            </div>

            <div className="mt-3 flex flex-col gap-3 lg:flex-row">
                {/* Chart */}
                <div
                    ref={chartBoxRef}
                    className="chart-no-focus min-w-0 flex-1"
                    style={{ height: "var(--chart-h)" }}
                >
                    {count === 0 ? (
                        <div className="flex h-full items-center justify-center text-sm text-gray-500">
                            No performance records available for this selection.
                        </div>
                    ) : (
                        <ResponsiveContainer width="100%" height="100%">
                            {chartType === "line" ? (
                                <LineChart {...chartProps}>
                                    {sharedParts}
                                    {visibleSeries.map(name => (
                                        <Line
                                            key={name}
                                            type="monotone"
                                            dataKey={name}
                                            name={nameOf(name)}
                                            stroke={colorOf(name)}
                                            strokeWidth={hoverSeries === name ? 3 : 2}
                                            strokeOpacity={dim(name)}
                                            dot={dense ? false : { r: 3 }}
                                            activeDot={{
                                                r: 5,
                                                onMouseEnter: () => setHoverSeries(name)
                                            }}
                                            onMouseEnter={() => setHoverSeries(name)}
                                            onMouseLeave={() => setHoverSeries(null)}
                                            isAnimationActive={false}
                                            connectNulls
                                        />
                                    ))}
                                </LineChart>
                            ) : (
                                <BarChart {...chartProps}>
                                    {sharedParts}
                                    {visibleSeries.map(name => (
                                        <Bar
                                            key={name}
                                            dataKey={name}
                                            name={nameOf(name)}
                                            fill={colorOf(name)}
                                            fillOpacity={dim(name)}
                                            onMouseEnter={() => setHoverSeries(name)}
                                            onMouseLeave={() => setHoverSeries(null)}
                                            maxBarSize={40}
                                            isAnimationActive={false}
                                        />
                                    ))}
                                </BarChart>
                            )}
                        </ResponsiveContainer>
                    )}
                </div>

                {/* Side panel: readout + legend (stacks under the chart on small screens) */}
                <div
                    className="chart-panel flex w-full shrink-0 flex-col gap-3 lg:w-72"
                >
                    {/* Readout */}
                    <div className="flex min-h-0 flex-1 flex-col rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs">
                        {activeRow ? (
                            <>
                                <div className="flex items-center justify-between">
                                    <span className="font-semibold text-gray-800">
                                        {activeRow.label}
                                    </span>
                                    {pinnedLabel === activeLabel && (
                                        <button
                                            className="text-gray-500 hover:text-gray-900"
                                            onClick={() => {
                                                userUnpinned.current = true;
                                                setPinnedLabel(null);
                                            }}
                                        >
                                            Pinned · unpin
                                        </button>
                                    )}
                                </div>

                                <div className="mt-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
                                    {readout.length === 0 && (
                                        <span className="text-gray-400">No values</span>
                                    )}
                                    {readout.map(({ name, value }) => {
                                        const focused = name === hoverSeries;
                                        return (
                                            <div
                                                key={name}
                                                className={`flex items-center justify-between gap-2 rounded px-2 py-1 ${
                                                    focused
                                                        ? "bg-white font-semibold shadow-sm ring-1 ring-gray-300"
                                                        : ""
                                                }`}
                                            >
                                                <span className="flex min-w-0 items-center gap-1.5">
                                                    <span
                                                        className="h-2 w-2 shrink-0 rounded-full"
                                                        style={{ backgroundColor: colorOf(name) }}
                                                    />
                                                    <span className="truncate text-gray-700">
                                                        {nameOf(name)}
                                                    </span>
                                                </span>
                                                <span className="shrink-0 text-gray-900">
                                                    {formatNumber(value)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        ) : (
                            <span className="text-gray-400">
                                Hover a bar or line to see whose value it is. Click to pin a point.
                            </span>
                        )}
                    </div>

                    {/* Legend: click to show/hide */}
                    {seriesKey && seriesNames.length > 1 && (
                        <div className="flex min-h-0 flex-1 flex-col rounded-md border border-gray-200 px-3 py-2">
                            <div className="mb-1 flex items-center justify-between text-xs text-gray-500">
                                <span>Series</span>
                                <span className="flex gap-2">
                                    <button
                                        className="hover:text-gray-900"
                                        onClick={() => setHiddenSeries(new Set())}
                                    >
                                        All
                                    </button>
                                    <button
                                        className="hover:text-gray-900"
                                        onClick={() => setHiddenSeries(new Set(seriesNames))}
                                    >
                                        None
                                    </button>
                                </span>
                            </div>

                            <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
                                {seriesNames.map(name => {
                                    const hidden = hiddenSeries.has(name);
                                    return (
                                        <button
                                            key={name}
                                            onClick={() => toggleSeries(name)}
                                            onMouseEnter={() => setHoverSeries(name)}
                                            onMouseLeave={() => setHoverSeries(null)}
                                            title={hidden ? "Show series" : "Hide series"}
                                            className={`flex items-center gap-1.5 rounded px-2 py-1 text-left text-xs hover:bg-gray-50 ${
                                                hidden ? "text-gray-400" : "text-gray-800"
                                            }`}
                                        >
                                            <span
                                                className="h-2 w-2 shrink-0 rounded-full"
                                                style={{
                                                    backgroundColor: hidden ? "#d1d5db" : colorOf(name)
                                                }}
                                            />
                                            <span className="truncate">{nameOf(name)}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}